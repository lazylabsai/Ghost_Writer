-- Ghost Writer user identity migration
-- Run this in the Supabase SQL editor before relying on email-primary onboarding.
-- The desktop app calls upsert_user_profile_by_email during onboarding/profile saves.

CREATE TABLE IF NOT EXISTS public.user_profiles (
  email TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  preferred_name TEXT,
  current_role TEXT,
  company TEXT,
  target_role TEXT,
  last_machine_id TEXT,
  app_version TEXT,
  os TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_profiles FROM anon, authenticated;

ALTER TABLE public.installations
  ADD COLUMN IF NOT EXISTS email TEXT;

CREATE INDEX IF NOT EXISTS idx_installations_email
  ON public.installations (email);

CREATE OR REPLACE FUNCTION public.upsert_user_profile_by_email(
  p_email TEXT,
  p_full_name TEXT,
  p_preferred_name TEXT DEFAULT NULL,
  p_current_role TEXT DEFAULT NULL,
  p_company TEXT DEFAULT NULL,
  p_target_role TEXT DEFAULT NULL,
  p_machine_id TEXT DEFAULT NULL,
  p_version TEXT DEFAULT NULL,
  p_os TEXT DEFAULT NULL
)
RETURNS TABLE (
  email TEXT,
  is_new_user BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalized_email TEXT := lower(trim(p_email));
  existed BOOLEAN;
BEGIN
  IF normalized_email IS NULL OR normalized_email = '' THEN
    RAISE EXCEPTION 'Email is required';
  END IF;

  IF normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$'
     OR length(normalized_email) > 320 THEN
    RAISE EXCEPTION 'Email is invalid';
  END IF;

  IF p_full_name IS NULL OR trim(p_full_name) = '' THEN
    RAISE EXCEPTION 'Full name is required';
  END IF;

  IF length(trim(p_full_name)) > 160
     OR length(coalesce(p_preferred_name, '')) > 160
     OR length(coalesce(p_current_role, '')) > 200
     OR length(coalesce(p_company, '')) > 200
     OR length(coalesce(p_target_role, '')) > 200 THEN
    RAISE EXCEPTION 'Profile field is too long';
  END IF;

  IF p_machine_id IS NULL OR trim(p_machine_id) = '' OR length(p_machine_id) > 200 THEN
    RAISE EXCEPTION 'Machine identifier is required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles up WHERE up.email = normalized_email
  ) INTO existed;

  INSERT INTO public.user_profiles (
    email,
    full_name,
    preferred_name,
    current_role,
    company,
    target_role,
    last_machine_id,
    app_version,
    os
  ) VALUES (
    normalized_email,
    trim(p_full_name),
    nullif(trim(coalesce(p_preferred_name, '')), ''),
    nullif(trim(coalesce(p_current_role, '')), ''),
    nullif(trim(coalesce(p_company, '')), ''),
    nullif(trim(coalesce(p_target_role, '')), ''),
    p_machine_id,
    p_version,
    p_os
  )
  ON CONFLICT (email) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    preferred_name = EXCLUDED.preferred_name,
    current_role = EXCLUDED.current_role,
    company = EXCLUDED.company,
    target_role = EXCLUDED.target_role,
    last_machine_id = EXCLUDED.last_machine_id,
    app_version = EXCLUDED.app_version,
    os = EXCLUDED.os,
    updated_at = now();

  IF p_machine_id IS NOT NULL AND p_machine_id != '' THEN
    UPDATE public.installations
    SET email = normalized_email
    WHERE machine_id = p_machine_id;
  END IF;

  RETURN QUERY SELECT normalized_email, NOT existed;
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_user_profile_by_email(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
) TO anon, authenticated;

-- The desktop client uses only the SECURITY DEFINER RPC above. Do not grant
-- direct INSERT/UPDATE/SELECT access to user_profiles for publishable/anon keys.
-- For authenticated multi-device identity, move profile ownership to auth.uid()
-- and replace email-primary authorization with Supabase Auth.

-- Future premium validation rule:
-- Update register_beta_user so it normalizes p_email and checks paid/trial state by email first,
-- then falls back to machine_id. This prevents duplicate accounts when users change handle/name
-- but keep the same email.
