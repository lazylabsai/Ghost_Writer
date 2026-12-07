import type { AppAccessState, AppPlanStatus } from '../../shared/ipcTypes';
import { isVersionBelowMinimum } from '../../shared/versionUtils';

export const OFFLINE_GRACE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface RemoteAppControlPayload {
  is_service_active?: boolean;
  maintenance_message?: string | null;
  min_supported_version?: string | null;
  force_update_message?: string | null;
  require_auth?: boolean;
  paywall_enabled?: boolean;
  trial_days?: number;
  checkout_url?: string | null;
  pricing_headline?: string | null;
  pricing_subheadline?: string | null;
  pricing_cta_label?: string | null;
  pricing_amount_label?: string | null;
  is_disabled?: boolean;
  disabled_reason?: string | null;
  plan_status?: string | null;
  trial_started_at?: string | null;
  trial_ends_at?: string | null;
  paid_until?: string | null;
  has_active_access?: boolean;
  remaining_trial_days?: number;
  server_time?: string | null;
}

export interface EvaluateAccessInput {
  remote: RemoteAppControlPayload;
  appVersion: string;
  machineId: string;
  defaultRequireAuth?: boolean;
  now?: Date;
  source?: AppAccessState['source'];
}

function normalizePlanStatus(rawStatus: string | null | undefined, isDisabled: boolean, paywallEnabled: boolean, trialEndsAt: string | null, paidUntil: string | null, nowMs: number): AppPlanStatus {
  if (isDisabled || rawStatus === 'disabled') {
    return 'disabled';
  }
  if (rawStatus === 'beta') {
    return 'beta';
  }
  if (rawStatus === 'pro' || rawStatus === 'paid') {
    if (paidUntil) {
      const paidMs = Date.parse(paidUntil);
      if (Number.isFinite(paidMs) && paidMs <= nowMs) {
        return 'expired';
      }
    }
    return 'pro';
  }
  if (rawStatus === 'trial') {
    if (trialEndsAt) {
      const endMs = Date.parse(trialEndsAt);
      if (Number.isFinite(endMs) && endMs <= nowMs) {
        return 'expired';
      }
    }
    return 'trial';
  }
  if (rawStatus === 'expired') {
    return 'expired';
  }
  return paywallEnabled ? 'free' : 'free';
}

export function evaluateAppAccessState(input: EvaluateAccessInput): AppAccessState {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const remote = input.remote;

  const isServiceActive = remote.is_service_active !== false;
  const maintenanceMessage = (remote.maintenance_message || '').trim();
  const minSupportedVersion = (remote.min_supported_version || '1.0.0').trim() || '1.0.0';
  const forceUpdateMessage = (remote.force_update_message || '').trim();
  const updateRequired = isVersionBelowMinimum(input.appVersion, minSupportedVersion);
  const requireAuth = remote.require_auth ?? input.defaultRequireAuth ?? true;
  const paywallEnabled = Boolean(remote.paywall_enabled);
  const isUserDisabled = Boolean(remote.is_disabled || remote.plan_status === 'disabled');
  const userDisabledReason = (remote.disabled_reason || '').trim();
  const trialEndsAt = remote.trial_ends_at || null;
  const paidUntil = remote.paid_until || null;

  const planStatus = normalizePlanStatus(
    remote.plan_status,
    isUserDisabled,
    paywallEnabled,
    trialEndsAt,
    paidUntil,
    nowMs
  );

  let remainingDays = 0;
  if (planStatus === 'trial' && trialEndsAt) {
    const diffMs = Date.parse(trialEndsAt) - nowMs;
    if (Number.isFinite(diffMs) && diffMs > 0) {
      remainingDays = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    }
  } else if (typeof remote.remaining_trial_days === 'number' && remote.remaining_trial_days > 0) {
    remainingDays = Math.ceil(remote.remaining_trial_days);
  }

  let hasActiveAccess = true;
  if (isUserDisabled) {
    hasActiveAccess = false;
  } else if (paywallEnabled) {
    if (planStatus === 'beta' || planStatus === 'pro') {
      hasActiveAccess = true;
    } else if (planStatus === 'trial') {
      if (trialEndsAt) {
        const endMs = Date.parse(trialEndsAt);
        hasActiveAccess = Number.isFinite(endMs) ? endMs > nowMs : false;
      } else {
        hasActiveAccess = false;
      }
    } else {
      hasActiveAccess = false;
    }
  }

  const status: AppAccessState['status'] = !isServiceActive || isUserDisabled
    ? 'disabled'
    : planStatus;

  return {
    status,
    isServiceActive,
    maintenanceMessage,
    isUserDisabled,
    userDisabledReason,
    updateRequired,
    minSupportedVersion,
    forceUpdateMessage,
    requireAuth,
    paywallEnabled,
    hasActiveAccess,
    planStatus,
    remainingDays,
    trialEndsAt,
    paidUntil,
    checkoutUrl: (remote.checkout_url || '').trim(),
    pricingHeadline: (remote.pricing_headline || 'Upgrade to Ghost Writer Pro').trim(),
    pricingSubheadline: (remote.pricing_subheadline || 'Unlock full access to Ghost Writer.').trim(),
    pricingCtaLabel: (remote.pricing_cta_label || 'Upgrade Now').trim(),
    pricingAmountLabel: (remote.pricing_amount_label || '').trim(),
    machineId: input.machineId,
    source: input.source || 'supabase',
    checkedAt: now.toISOString(),
    isBetaUser: planStatus === 'beta',
    betaUsersCount: 0,
    launchMode: paywallEnabled ? 'paid' : 'beta-free',
    monetizationEnabled: paywallEnabled,
  };
}

export function canUseOfflineGrace(
  cachedState: AppAccessState | null | undefined,
  currentAppVersion: string,
  now: Date = new Date()
): { usable: boolean; state: AppAccessState | null } {
  if (!cachedState) {
    return { usable: false, state: null };
  }

  const updateRequired = isVersionBelowMinimum(currentAppVersion, cachedState.minSupportedVersion);
  const recomputedState: AppAccessState = {
    ...cachedState,
    updateRequired,
    source: 'offline-grace',
  };

  // Never allow offline mode to bypass a previously observed block (kill switch, user ban, force update, or paywall).
  if (
    !cachedState.isServiceActive ||
    cachedState.isUserDisabled ||
    updateRequired ||
    (cachedState.paywallEnabled && !cachedState.hasActiveAccess)
  ) {
    return { usable: false, state: recomputedState };
  }

  // Re-evaluate time-bounded trial/pro expiry offline so expired plans cannot linger forever.
  const nowMs = now.getTime();
  if (cachedState.paywallEnabled) {
    if (cachedState.planStatus === 'trial' && cachedState.trialEndsAt) {
      const endMs = Date.parse(cachedState.trialEndsAt);
      if (!Number.isFinite(endMs) || endMs <= nowMs) {
        return {
          usable: false,
          state: {
            ...recomputedState,
            planStatus: 'expired',
            status: 'expired',
            hasActiveAccess: false,
            remainingDays: 0,
          },
        };
      }
    }
    if (cachedState.planStatus === 'pro' && cachedState.paidUntil) {
      const paidMs = Date.parse(cachedState.paidUntil);
      if (Number.isFinite(paidMs) && paidMs <= nowMs) {
        return {
          usable: false,
          state: {
            ...recomputedState,
            planStatus: 'expired',
            status: 'expired',
            hasActiveAccess: false,
          },
        };
      }
    }
  }

  const checkedAtMs = Date.parse(cachedState.checkedAt);
  if (!Number.isFinite(checkedAtMs) || nowMs - checkedAtMs > OFFLINE_GRACE_WINDOW_MS) {
    return { usable: false, state: null };
  }

  return { usable: true, state: recomputedState };
}
