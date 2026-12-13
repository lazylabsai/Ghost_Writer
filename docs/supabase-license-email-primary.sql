-- Ghost Writer email-primary licensing migration
-- Run after docs/supabase-user-identity.sql and your existing register_beta_user function.
-- This replaces register_beta_user with an email-first lookup while preserving machine_id tracking.

ALTER TABLE public.installations ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.installations ADD COLUMN IF NOT EXISTS full_name TEXT;
ALTER TABLE public.installations ADD COLUMN IF NOT EXISTS app_version TEXT;
ALTER TABLE public.installations ADD COLUMN IF NOT EXISTS os TEXT;
ALTER TABLE public.installations ADD COLUMN IF NOT EXISTS first_opened_at TIMESTAMPTZ;
ALTER TABLE public.installations ADD COLUMN IF NOT EXISTS trial_started_at TIMESTAMPTZ;
ALTER TABLE public.installations ADD COLUMN IF NOT EXISTS has_paid_license BOOLEAN DEFAULT false;
ALTER TABLE public.installations ADD COLUMN IF NOT EXISTS license_key TEXT;
ALTER TABLE public.installations ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.installations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

CREATE OR REPLACE FUNCTION public.register_beta_user(
  p_machine_id TEXT,
  p_version TEXT DEFAULT NULL,
  p_os TEXT DEFAULT NULL,
  p_full_name TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL
)
RETURNS TABLE (
  is_new_user BOOLEAN,
  trial_started_at TIMESTAMPTZ,
  days_remaining NUMERIC,
  has_paid_license BOOLEAN,
  total_beta_users BIGINT,
  is_beta_program_active BOOLEAN,
  is_beta_expired BOOLEAN,
  is_service_active BOOLEAN,
  maintenance_message TEXT,
  license_key TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalized_email TEXT := lower(trim(coalesce(p_email, '')));
  existing_installation public.installations%ROWTYPE;
  email_installation public.installations%ROWTYPE;
  beta_limit INTEGER := 1000;
  beta_active BOOLEAN := true;
  service_active BOOLEAN := true;
  maintenance_msg TEXT := '';
  now_ts TIMESTAMPTZ := now();
  trial_days INTEGER := 3;
  computed_days_remaining NUMERIC := 0;
  computed_is_new BOOLEAN := false;
  computed_has_paid BOOLEAN := false;
  computed_license_key TEXT := NULL;
  computed_trial_started TIMESTAMPTZ := now_ts;
  total_users BIGINT := 0;
BEGIN
  IF p_machine_id IS NULL OR trim(p_machine_id) = '' OR length(p_machine_id) > 200 THEN
    RAISE EXCEPTION 'Machine identifier is required';
  END IF;

  SELECT *
  INTO existing_installation
  FROM public.installations
  WHERE machine_id = p_machine_id;

  IF normalized_email <> '' THEN
    SELECT *
    INTO email_installation
    FROM public.installations
    WHERE lower(trim(coalesce(email, ''))) = normalized_email
    ORDER BY
      has_paid_license DESC,
      coalesce(trial_started_at, first_opened_at, created_at) ASC
    LIMIT 1;
  END IF;

  IF existing_installation.machine_id IS NULL THEN
    computed_is_new := true;
    computed_trial_started := now_ts;

    INSERT INTO public.installations (
      machine_id,
      email,
      full_name,
      app_version,
      os,
      first_opened_at,
      trial_started_at,
      has_paid_license,
      license_key,
      created_at,
      updated_at
    ) VALUES (
      p_machine_id,
      nullif(normalized_email, ''),
      nullif(trim(coalesce(p_full_name, '')), ''),
      p_version,
      p_os,
      now_ts,
      coalesce(email_installation.trial_started_at, email_installation.first_opened_at, now_ts),
      coalesce(email_installation.has_paid_license, false),
      email_installation.license_key,
      now_ts,
      now_ts
    );
  ELSE
    computed_is_new := false;
    computed_trial_started := coalesce(
      existing_installation.trial_started_at,
      existing_installation.first_opened_at,
      email_installation.trial_started_at,
      email_installation.first_opened_at,
      now_ts
    );

    UPDATE public.installations
    SET
      email = coalesce(nullif(normalized_email, ''), email),
      full_name = coalesce(nullif(trim(coalesce(p_full_name, '')), ''), full_name),
      app_version = coalesce(p_version, app_version),
      os = coalesce(p_os, os),
      has_paid_license = existing_installation.has_paid_license
        OR coalesce(email_installation.has_paid_license, false),
      license_key = coalesce(existing_installation.license_key, email_installation.license_key),
      updated_at = now_ts
    WHERE machine_id = p_machine_id;
  END IF;

  SELECT *
  INTO existing_installation
  FROM public.installations
  WHERE machine_id = p_machine_id;

  computed_has_paid := coalesce(existing_installation.has_paid_license, false);
  computed_license_key := existing_installation.license_key;
  computed_trial_started := coalesce(
    existing_installation.trial_started_at,
    existing_installation.first_opened_at,
    now_ts
  );

  SELECT count(*)::BIGINT
  INTO total_users
  FROM public.installations;

  BEGIN
    SELECT
      coalesce((value->>'beta_limit')::INTEGER, beta_limit),
      coalesce((value->>'is_beta_program_active')::BOOLEAN, beta_active),
      coalesce((value->>'is_service_active')::BOOLEAN, service_active),
      coalesce(value->>'maintenance_message', maintenance_msg)
    INTO beta_limit, beta_active, service_active, maintenance_msg
    FROM public.global_config
    WHERE key = 'launch'
    LIMIT 1;
  EXCEPTION WHEN undefined_table THEN
    NULL;
  END;

  IF computed_has_paid THEN
    computed_days_remaining := 0;
  ELSIF beta_active AND total_users <= beta_limit THEN
    computed_days_remaining := trial_days;
  ELSE
    computed_days_remaining := greatest(
      0,
      trial_days - extract(epoch FROM (now_ts - computed_trial_started)) / 86400.0
    );
  END IF;

  RETURN QUERY SELECT
    computed_is_new,
    computed_trial_started,
    computed_days_remaining,
    computed_has_paid,
    total_users,
    beta_active,
    NOT beta_active,
    service_active,
    maintenance_msg,
    computed_license_key;
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_beta_user(TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
