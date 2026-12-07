-- Ghost Writer: Mandatory Auth, User Login Tracking, Remote Kill Switch,
-- Minimum Supported Version, Per-User Disablement, and Future Paywall Control.
-- Apply via Supabase migration (`auth_and_remote_app_control`).

CREATE TABLE IF NOT EXISTS public.app_control_config (
  id TEXT PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  is_service_active BOOLEAN NOT NULL DEFAULT true,
  maintenance_message TEXT NOT NULL DEFAULT '',
  min_supported_version TEXT NOT NULL DEFAULT '1.0.0',
  force_update_message TEXT NOT NULL DEFAULT '',
  require_auth BOOLEAN NOT NULL DEFAULT true,
  paywall_enabled BOOLEAN NOT NULL DEFAULT false,
  trial_days INTEGER NOT NULL DEFAULT 7,
  checkout_url TEXT NOT NULL DEFAULT '',
  pricing_headline TEXT NOT NULL DEFAULT 'Upgrade to Ghost Writer Pro',
  pricing_subheadline TEXT NOT NULL DEFAULT 'Unlock unlimited access to Ghost Writer.',
  pricing_cta_label TEXT NOT NULL DEFAULT 'Upgrade Now',
  pricing_amount_label TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.app_control_config (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.app_control_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_control_config FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.app_control_config TO anon, authenticated;

DROP POLICY IF EXISTS "app_control_config_public_read" ON public.app_control_config;
CREATE POLICY "app_control_config_public_read"
  ON public.app_control_config
  FOR SELECT
  TO anon, authenticated
  USING (id = 'default');

CREATE TABLE IF NOT EXISTS public.user_accounts (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  preferred_name TEXT,
  "current_role" TEXT,
  company TEXT,
  target_role TEXT,
  last_machine_id TEXT,
  app_version TEXT,
  os TEXT,
  login_count INTEGER NOT NULL DEFAULT 1,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.user_accounts TO authenticated;

DROP POLICY IF EXISTS "user_accounts_select_own" ON public.user_accounts;
CREATE POLICY "user_accounts_select_own"
  ON public.user_accounts
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_accounts_insert_own" ON public.user_accounts;
CREATE POLICY "user_accounts_insert_own"
  ON public.user_accounts
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_accounts_update_own" ON public.user_accounts;
CREATE POLICY "user_accounts_update_own"
  ON public.user_accounts
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.user_entitlements (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  plan_status TEXT NOT NULL DEFAULT 'free'
    CHECK (plan_status IN ('free', 'beta', 'trial', 'pro', 'disabled')),
  is_disabled BOOLEAN NOT NULL DEFAULT false,
  disabled_reason TEXT NOT NULL DEFAULT '',
  trial_started_at TIMESTAMPTZ,
  trial_ends_at TIMESTAMPTZ,
  paid_until TIMESTAMPTZ,
  license_key TEXT,
  payment_provider TEXT,
  external_customer_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_entitlements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_entitlements TO authenticated;

DROP POLICY IF EXISTS "user_entitlements_select_own" ON public.user_entitlements;
CREATE POLICY "user_entitlements_select_own"
  ON public.user_entitlements
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.user_login_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  machine_id TEXT,
  event_type TEXT NOT NULL
    CHECK (event_type IN ('sign_up', 'sign_in', 'app_launch', 'heartbeat', 'sign_out', 'license_redeemed')),
  app_version TEXT,
  os TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_login_events_user_created
  ON public.user_login_events (user_id, created_at DESC);

ALTER TABLE public.user_login_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_login_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.user_login_events TO authenticated;

DROP POLICY IF EXISTS "user_login_events_select_own" ON public.user_login_events;
CREATE POLICY "user_login_events_select_own"
  ON public.user_login_events
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_login_events_insert_own" ON public.user_login_events;
CREATE POLICY "user_login_events_insert_own"
  ON public.user_login_events
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.license_codes (
  code TEXT PRIMARY KEY,
  plan_status TEXT NOT NULL DEFAULT 'pro'
    CHECK (plan_status IN ('beta', 'pro')),
  duration_days INTEGER,
  max_redemptions INTEGER NOT NULL DEFAULT 1,
  redemption_count INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.license_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.license_codes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_app_control()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  cfg public.app_control_config%ROWTYPE;
BEGIN
  SELECT *
  INTO cfg
  FROM public.app_control_config
  WHERE id = 'default'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'is_service_active', true,
      'maintenance_message', '',
      'min_supported_version', '1.0.0',
      'force_update_message', '',
      'require_auth', true,
      'paywall_enabled', false,
      'trial_days', 7,
      'checkout_url', '',
      'pricing_headline', 'Upgrade to Ghost Writer Pro',
      'pricing_subheadline', 'Unlock unlimited access to Ghost Writer.',
      'pricing_cta_label', 'Upgrade Now',
      'pricing_amount_label', '',
      'server_time', now()
    );
  END IF;

  RETURN jsonb_build_object(
    'is_service_active', cfg.is_service_active,
    'maintenance_message', cfg.maintenance_message,
    'min_supported_version', cfg.min_supported_version,
    'force_update_message', cfg.force_update_message,
    'require_auth', cfg.require_auth,
    'paywall_enabled', cfg.paywall_enabled,
    'trial_days', cfg.trial_days,
    'checkout_url', cfg.checkout_url,
    'pricing_headline', cfg.pricing_headline,
    'pricing_subheadline', cfg.pricing_subheadline,
    'pricing_cta_label', cfg.pricing_cta_label,
    'pricing_amount_label', cfg.pricing_amount_label,
    'server_time', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_app_control() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_app_control() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_user_access_state(
  p_machine_id TEXT DEFAULT NULL,
  p_app_version TEXT DEFAULT NULL,
  p_os TEXT DEFAULT NULL,
  p_event_type TEXT DEFAULT 'app_launch',
  p_full_name TEXT DEFAULT NULL,
  p_preferred_name TEXT DEFAULT NULL,
  p_current_role TEXT DEFAULT NULL,
  p_company TEXT DEFAULT NULL,
  p_target_role TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_email TEXT;
  v_now TIMESTAMPTZ := now();
  v_event TEXT := coalesce(nullif(trim(p_event_type), ''), 'app_launch');
  cfg public.app_control_config%ROWTYPE;
  ent public.user_entitlements%ROWTYPE;
  v_initial_plan TEXT := 'free';
  v_initial_trial_started TIMESTAMPTZ := NULL;
  v_initial_trial_ends TIMESTAMPTZ := NULL;
  v_has_access BOOLEAN := true;
  v_remaining_days NUMERIC := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT lower(trim(coalesce(u.email, '')))
  INTO v_email
  FROM auth.users u
  WHERE u.id = v_user_id;

  IF v_email IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authenticated user email not found';
  END IF;

  IF v_event NOT IN ('sign_up', 'sign_in', 'app_launch', 'heartbeat', 'sign_out', 'license_redeemed') THEN
    v_event := 'app_launch';
  END IF;

  SELECT *
  INTO cfg
  FROM public.app_control_config
  WHERE id = 'default'
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.app_control_config (id)
    VALUES ('default')
    ON CONFLICT (id) DO NOTHING;

    SELECT *
    INTO cfg
    FROM public.app_control_config
    WHERE id = 'default'
    LIMIT 1;
  END IF;

  INSERT INTO public.user_accounts (
    user_id,
    email,
    full_name,
    preferred_name,
    "current_role",
    company,
    target_role,
    last_machine_id,
    app_version,
    os,
    login_count,
    last_seen_at,
    created_at,
    updated_at
  ) VALUES (
    v_user_id,
    v_email,
    coalesce(nullif(trim(coalesce(p_full_name, '')), ''), ''),
    nullif(trim(coalesce(p_preferred_name, '')), ''),
    nullif(trim(coalesce(p_current_role, '')), ''),
    nullif(trim(coalesce(p_company, '')), ''),
    nullif(trim(coalesce(p_target_role, '')), ''),
    nullif(trim(coalesce(p_machine_id, '')), ''),
    nullif(trim(coalesce(p_app_version, '')), ''),
    nullif(trim(coalesce(p_os, '')), ''),
    1,
    v_now,
    v_now,
    v_now
  )
  ON CONFLICT (user_id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = coalesce(nullif(EXCLUDED.full_name, ''), public.user_accounts.full_name),
    preferred_name = coalesce(EXCLUDED.preferred_name, public.user_accounts.preferred_name),
    "current_role" = coalesce(EXCLUDED."current_role", public.user_accounts."current_role"),
    company = coalesce(EXCLUDED.company, public.user_accounts.company),
    target_role = coalesce(EXCLUDED.target_role, public.user_accounts.target_role),
    last_machine_id = coalesce(EXCLUDED.last_machine_id, public.user_accounts.last_machine_id),
    app_version = coalesce(EXCLUDED.app_version, public.user_accounts.app_version),
    os = coalesce(EXCLUDED.os, public.user_accounts.os),
    login_count = CASE
      WHEN v_event IN ('sign_up', 'sign_in') THEN public.user_accounts.login_count + 1
      ELSE public.user_accounts.login_count
    END,
    last_seen_at = v_now,
    updated_at = v_now;

  IF cfg.paywall_enabled AND coalesce(cfg.trial_days, 0) > 0 THEN
    v_initial_plan := 'trial';
    v_initial_trial_started := v_now;
    v_initial_trial_ends := v_now + make_interval(days => cfg.trial_days);
  END IF;

  INSERT INTO public.user_entitlements (
    user_id,
    email,
    plan_status,
    trial_started_at,
    trial_ends_at,
    created_at,
    updated_at
  ) VALUES (
    v_user_id,
    v_email,
    v_initial_plan,
    v_initial_trial_started,
    v_initial_trial_ends,
    v_now,
    v_now
  )
  ON CONFLICT (user_id) DO NOTHING;

  SELECT *
  INTO ent
  FROM public.user_entitlements
  WHERE user_id = v_user_id;

  IF ent.email IS DISTINCT FROM v_email THEN
    UPDATE public.user_entitlements
    SET email = v_email, updated_at = v_now
    WHERE user_id = v_user_id;
    ent.email := v_email;
  END IF;

  -- Keep legacy user_profiles table synced if present in older schemas.
  BEGIN
    INSERT INTO public.user_profiles (
      email,
      full_name,
      preferred_name,
      "current_role",
      company,
      target_role,
      last_machine_id,
      app_version,
      os
    ) VALUES (
      v_email,
      coalesce(nullif(trim(coalesce(p_full_name, '')), ''), v_email),
      nullif(trim(coalesce(p_preferred_name, '')), ''),
      nullif(trim(coalesce(p_current_role, '')), ''),
      nullif(trim(coalesce(p_company, '')), ''),
      nullif(trim(coalesce(p_target_role, '')), ''),
      nullif(trim(coalesce(p_machine_id, '')), ''),
      nullif(trim(coalesce(p_app_version, '')), ''),
      nullif(trim(coalesce(p_os, '')), '')
    )
    ON CONFLICT (email) DO UPDATE SET
      full_name = coalesce(nullif(EXCLUDED.full_name, ''), public.user_profiles.full_name),
      preferred_name = coalesce(EXCLUDED.preferred_name, public.user_profiles.preferred_name),
      "current_role" = coalesce(EXCLUDED."current_role", public.user_profiles."current_role"),
      company = coalesce(EXCLUDED.company, public.user_profiles.company),
      target_role = coalesce(EXCLUDED.target_role, public.user_profiles.target_role),
      last_machine_id = coalesce(EXCLUDED.last_machine_id, public.user_profiles.last_machine_id),
      app_version = coalesce(EXCLUDED.app_version, public.user_profiles.app_version),
      os = coalesce(EXCLUDED.os, public.user_profiles.os),
      updated_at = v_now;
  EXCEPTION WHEN undefined_table OR undefined_column THEN
    NULL;
  END;

  INSERT INTO public.user_login_events (
    user_id,
    email,
    machine_id,
    event_type,
    app_version,
    os,
    created_at
  ) VALUES (
    v_user_id,
    v_email,
    nullif(trim(coalesce(p_machine_id, '')), ''),
    v_event,
    nullif(trim(coalesce(p_app_version, '')), ''),
    nullif(trim(coalesce(p_os, '')), ''),
    v_now
  );

  IF ent.is_disabled OR ent.plan_status = 'disabled' THEN
    v_has_access := false;
  ELSIF cfg.paywall_enabled THEN
    IF ent.plan_status = 'beta' THEN
      v_has_access := true;
    ELSIF ent.plan_status = 'pro' THEN
      v_has_access := (ent.paid_until IS NULL OR ent.paid_until > v_now);
    ELSIF ent.plan_status = 'trial' AND ent.trial_ends_at IS NOT NULL AND ent.trial_ends_at > v_now THEN
      v_has_access := true;
      v_remaining_days := ceil(extract(epoch FROM (ent.trial_ends_at - v_now)) / 86400.0);
    ELSE
      v_has_access := false;
    END IF;
  ELSE
    v_has_access := true;
  END IF;

  RETURN jsonb_build_object(
    'is_service_active', cfg.is_service_active,
    'maintenance_message', cfg.maintenance_message,
    'min_supported_version', cfg.min_supported_version,
    'force_update_message', cfg.force_update_message,
    'require_auth', cfg.require_auth,
    'paywall_enabled', cfg.paywall_enabled,
    'trial_days', cfg.trial_days,
    'checkout_url', cfg.checkout_url,
    'pricing_headline', cfg.pricing_headline,
    'pricing_subheadline', cfg.pricing_subheadline,
    'pricing_cta_label', cfg.pricing_cta_label,
    'pricing_amount_label', cfg.pricing_amount_label,
    'is_disabled', ent.is_disabled,
    'disabled_reason', ent.disabled_reason,
    'plan_status', ent.plan_status,
    'trial_started_at', ent.trial_started_at,
    'trial_ends_at', ent.trial_ends_at,
    'paid_until', ent.paid_until,
    'has_active_access', v_has_access,
    'remaining_trial_days', v_remaining_days,
    'server_time', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_user_access_state(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_user_access_state(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.redeem_license_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_email TEXT;
  v_now TIMESTAMPTZ := now();
  v_normalized_code TEXT := upper(trim(coalesce(p_code, '')));
  v_code public.license_codes%ROWTYPE;
  v_paid_until TIMESTAMPTZ := NULL;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_normalized_code = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Enter a valid access code.');
  END IF;

  SELECT lower(trim(coalesce(u.email, '')))
  INTO v_email
  FROM auth.users u
  WHERE u.id = v_user_id;

  SELECT *
  INTO v_code
  FROM public.license_codes
  WHERE upper(code) = v_normalized_code
  FOR UPDATE;

  IF NOT FOUND
     OR NOT v_code.is_active
     OR (v_code.expires_at IS NOT NULL AND v_code.expires_at <= v_now)
     OR v_code.redemption_count >= v_code.max_redemptions THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid or already redeemed access code.');
  END IF;

  IF v_code.duration_days IS NOT NULL AND v_code.duration_days > 0 THEN
    v_paid_until := v_now + make_interval(days => v_code.duration_days);
  END IF;

  UPDATE public.license_codes
  SET redemption_count = redemption_count + 1
  WHERE code = v_code.code;

  INSERT INTO public.user_entitlements (
    user_id,
    email,
    plan_status,
    is_disabled,
    disabled_reason,
    paid_until,
    license_key,
    payment_provider,
    created_at,
    updated_at
  ) VALUES (
    v_user_id,
    coalesce(v_email, ''),
    v_code.plan_status,
    false,
    '',
    v_paid_until,
    v_code.code,
    'license_code',
    v_now,
    v_now
  )
  ON CONFLICT (user_id) DO UPDATE SET
    email = coalesce(nullif(v_email, ''), public.user_entitlements.email),
    plan_status = v_code.plan_status,
    paid_until = v_paid_until,
    license_key = v_code.code,
    payment_provider = 'license_code',
    updated_at = v_now;

  INSERT INTO public.user_login_events (
    user_id,
    email,
    event_type,
    created_at
  ) VALUES (
    v_user_id,
    coalesce(v_email, ''),
    'license_redeemed',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'plan_status', v_code.plan_status,
    'paid_until', v_paid_until
  );
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_license_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_license_code(TEXT) TO authenticated;
