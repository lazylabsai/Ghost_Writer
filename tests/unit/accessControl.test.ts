import { describe, expect, it } from 'vitest';
import { canUseOfflineGrace, evaluateAppAccessState } from '../../electron/services/accessPolicy';

describe('accessPolicy', () => {
  const fixedNow = new Date('2026-12-07T00:00:00.000Z');

  it('grants free access when service is active and paywall is disabled', () => {
    const state = evaluateAppAccessState({
      remote: {
        is_service_active: true,
        min_supported_version: '1.0.0',
        require_auth: true,
        paywall_enabled: false,
        plan_status: 'free',
      },
      appVersion: '1.0.0',
      machineId: 'machine-1',
      now: fixedNow,
    });

    expect(state.isServiceActive).toBe(true);
    expect(state.updateRequired).toBe(false);
    expect(state.isUserDisabled).toBe(false);
    expect(state.paywallEnabled).toBe(false);
    expect(state.hasActiveAccess).toBe(true);
  });

  it('triggers global kill switch and force update independently', () => {
    const killed = evaluateAppAccessState({
      remote: {
        is_service_active: false,
        maintenance_message: 'Scheduled maintenance',
      },
      appVersion: '1.0.0',
      machineId: 'machine-1',
      now: fixedNow,
    });
    expect(killed.isServiceActive).toBe(false);
    expect(killed.maintenanceMessage).toBe('Scheduled maintenance');

    const outdated = evaluateAppAccessState({
      remote: {
        is_service_active: true,
        min_supported_version: '1.1.0',
        force_update_message: 'Upgrade required for security fix',
      },
      appVersion: '1.0.0',
      machineId: 'machine-1',
      now: fixedNow,
    });
    expect(outdated.updateRequired).toBe(true);
    expect(outdated.forceUpdateMessage).toBe('Upgrade required for security fix');
  });

  it('blocks disabled users even when paywall is turned off', () => {
    const disabled = evaluateAppAccessState({
      remote: {
        is_service_active: true,
        paywall_enabled: false,
        is_disabled: true,
        disabled_reason: 'Account suspended',
        plan_status: 'free',
      },
      appVersion: '1.0.0',
      machineId: 'machine-1',
      now: fixedNow,
    });

    expect(disabled.isUserDisabled).toBe(true);
    expect(disabled.hasActiveAccess).toBe(false);
    expect(disabled.status).toBe('disabled');
  });

  it('enforces paywall rules when enabled across free, active trial, expired trial, beta, and pro', () => {
    const freeBlocked = evaluateAppAccessState({
      remote: { paywall_enabled: true, plan_status: 'free' },
      appVersion: '1.0.0',
      machineId: 'm1',
      now: fixedNow,
    });
    expect(freeBlocked.hasActiveAccess).toBe(false);

    const activeTrial = evaluateAppAccessState({
      remote: {
        paywall_enabled: true,
        plan_status: 'trial',
        trial_ends_at: '2026-12-10T00:00:00.000Z',
      },
      appVersion: '1.0.0',
      machineId: 'm1',
      now: fixedNow,
    });
    expect(activeTrial.hasActiveAccess).toBe(true);
    expect(activeTrial.remainingDays).toBe(3);

    const expiredTrial = evaluateAppAccessState({
      remote: {
        paywall_enabled: true,
        plan_status: 'trial',
        trial_ends_at: '2026-12-06T23:00:00.000Z',
      },
      appVersion: '1.0.0',
      machineId: 'm1',
      now: fixedNow,
    });
    expect(expiredTrial.hasActiveAccess).toBe(false);
    expect(expiredTrial.planStatus).toBe('expired');

    const proActive = evaluateAppAccessState({
      remote: {
        paywall_enabled: true,
        plan_status: 'pro',
        paid_until: null,
      },
      appVersion: '1.0.0',
      machineId: 'm1',
      now: fixedNow,
    });
    expect(proActive.hasActiveAccess).toBe(true);
  });

  it('never lets offline grace bypass cached blocks or expired grace windows', () => {
    const validCached = evaluateAppAccessState({
      remote: { is_service_active: true, paywall_enabled: false, plan_status: 'free' },
      appVersion: '1.0.0',
      machineId: 'm1',
      now: fixedNow,
    });
    const twoDaysLater = new Date(fixedNow.getTime() + 2 * 24 * 60 * 60 * 1000);
    expect(canUseOfflineGrace(validCached, '1.0.0', twoDaysLater).usable).toBe(true);

    const tenDaysLater = new Date(fixedNow.getTime() + 10 * 24 * 60 * 60 * 1000);
    expect(canUseOfflineGrace(validCached, '1.0.0', tenDaysLater).usable).toBe(false);

    const disabledCached = evaluateAppAccessState({
      remote: { is_service_active: true, is_disabled: true },
      appVersion: '1.0.0',
      machineId: 'm1',
      now: fixedNow,
    });
    const blockedGrace = canUseOfflineGrace(disabledCached, '1.0.0', twoDaysLater);
    expect(blockedGrace.usable).toBe(false);
    expect(blockedGrace.state?.isUserDisabled).toBe(true);
  });
});
