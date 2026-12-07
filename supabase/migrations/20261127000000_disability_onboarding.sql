-- ====================================================================
-- AccessOne AI — Disability onboarding, guardian, NGO and consent
-- Run once in Supabase Dashboard → SQL Editor → New query → Run.
-- Safe to re-run (idempotent).
-- ====================================================================

-- 1. Profile: disabilities + onboarding state -------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS disabilities TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS disability_notes TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS date_of_birth DATE,
  ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_disabilities_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_disabilities_check
  CHECK (disabilities <@ ARRAY['visual','hearing','speech','deafblind','locomotor','cognitive']::TEXT[]);

-- 2. Guardians (one per user) -----------------------------------------
CREATE TABLE IF NOT EXISTS public.guardians (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 1),
  relationship TEXT NOT NULL,
  phone TEXT NOT NULL CHECK (length(regexp_replace(phone, '\D', '', 'g')) BETWEEN 7 AND 15),
  email TEXT,
  address TEXT,
  id_proof_type TEXT,
  id_proof_number TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

DROP TRIGGER IF EXISTS set_guardians_updated_at ON public.guardians;
CREATE TRIGGER set_guardians_updated_at
  BEFORE UPDATE ON public.guardians
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 3. NGO affiliation (optional, one per user) -------------------------
CREATE TABLE IF NOT EXISTS public.ngo_affiliations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  affiliated_member TEXT NOT NULL DEFAULT 'self' CHECK (affiliated_member IN ('self', 'guardian', 'both')),
  ngo_name TEXT NOT NULL CHECK (length(trim(ngo_name)) > 1),
  registration_number TEXT,
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  office_address TEXT,
  office_latitude NUMERIC(10, 7) CHECK (office_latitude BETWEEN -90 AND 90),
  office_longitude NUMERIC(10, 7) CHECK (office_longitude BETWEEN -180 AND 180),
  location_accuracy_m NUMERIC(8, 2),
  location_captured_at TIMESTAMPTZ,
  verification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

DROP TRIGGER IF EXISTS set_ngo_affiliations_updated_at ON public.ngo_affiliations;
CREATE TRIGGER set_ngo_affiliations_updated_at
  BEFORE UPDATE ON public.ngo_affiliations
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Only an administrator (SQL Editor or service role) may mark an NGO as verified/rejected.
-- Any change made by the user puts the record back to 'pending' for re-verification.
CREATE OR REPLACE FUNCTION public.protect_ngo_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Requests from signed-in app users carry a user id; admins (SQL Editor /
  -- service role) do not, so only end users are prevented from self-verifying.
  IF auth.uid() IS NOT NULL AND coalesce(auth.role(), '') <> 'service_role' THEN
    NEW.verification_status := 'pending';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_ngo_verification ON public.ngo_affiliations;
CREATE TRIGGER protect_ngo_verification
  BEFORE INSERT OR UPDATE ON public.ngo_affiliations
  FOR EACH ROW EXECUTE FUNCTION public.protect_ngo_verification();

-- 4. Consent records (append-only legal record) -----------------------
CREATE TABLE IF NOT EXISTS public.consent_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  terms_version TEXT NOT NULL,
  accepted BOOLEAN NOT NULL DEFAULT TRUE CHECK (accepted),
  signer_name TEXT NOT NULL CHECK (length(trim(signer_name)) > 1),
  signer_role TEXT NOT NULL CHECK (signer_role IN ('self', 'guardian')),
  signature_svg TEXT NOT NULL CHECK (length(signature_svg) BETWEEN 50 AND 200000),
  signed_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  device_info JSONB DEFAULT '{}'::jsonb NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_consent_records_user ON public.consent_records(user_id, signed_at DESC);

-- 5. Row Level Security ------------------------------------------------
ALTER TABLE public.guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ngo_affiliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "guardians_all_own" ON public.guardians;
CREATE POLICY "guardians_all_own" ON public.guardians
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "ngo_all_own" ON public.ngo_affiliations;
CREATE POLICY "ngo_all_own" ON public.ngo_affiliations
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Consents: users can read and add their own, never edit or delete them.
DROP POLICY IF EXISTS "consent_select_own" ON public.consent_records;
CREATE POLICY "consent_select_own" ON public.consent_records
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "consent_insert_own" ON public.consent_records;
CREATE POLICY "consent_insert_own" ON public.consent_records
  FOR INSERT WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.guardians TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ngo_affiliations TO authenticated;
GRANT SELECT, INSERT ON public.consent_records TO authenticated;

-- Onboarding can only be marked complete once a signed consent exists
-- (users can update their own profile, so enforce this in the database).
CREATE OR REPLACE FUNCTION public.require_consent_for_onboarding()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.onboarding_completed AND NOT coalesce(OLD.onboarding_completed, FALSE)
     AND NOT EXISTS (SELECT 1 FROM public.consent_records WHERE user_id = NEW.id) THEN
    RAISE EXCEPTION 'Onboarding requires a signed consent record';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS require_consent_for_onboarding ON public.profiles;
CREATE TRIGGER require_consent_for_onboarding
  BEFORE UPDATE OF onboarding_completed ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.require_consent_for_onboarding();

-- 6. Atomic onboarding save -------------------------------------------
-- Saves disabilities, guardian, optional NGO and the signed consent in ONE
-- transaction (all or nothing). Runs as the calling user, so RLS applies.
CREATE OR REPLACE FUNCTION public.complete_onboarding(payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  uid UUID := auth.uid();
  g JSONB := payload->'guardian';
  n JSONB := payload->'ngo';
  c JSONB := payload->'consent';
  v_disabilities TEXT[];
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT coalesce(array_agg(value), '{}') INTO v_disabilities
  FROM jsonb_array_elements_text(coalesce(payload->'disabilities', '[]'::jsonb));
  IF cardinality(v_disabilities) = 0 THEN
    RAISE EXCEPTION 'Select at least one disability';
  END IF;
  IF g IS NULL OR coalesce(trim(g->>'full_name'), '') = '' OR coalesce(trim(g->>'phone'), '') = '' THEN
    RAISE EXCEPTION 'Guardian name and phone are required';
  END IF;
  IF c IS NULL OR coalesce(c->>'signature_svg', '') = '' THEN
    RAISE EXCEPTION 'A signed consent is required';
  END IF;

  INSERT INTO public.guardians (user_id, full_name, relationship, phone, email, address, id_proof_type, id_proof_number)
  VALUES (uid, trim(g->>'full_name'), coalesce(nullif(trim(g->>'relationship'), ''), 'Guardian'), trim(g->>'phone'),
          nullif(trim(g->>'email'), ''), nullif(trim(g->>'address'), ''),
          nullif(trim(g->>'id_proof_type'), ''), nullif(trim(g->>'id_proof_number'), ''))
  ON CONFLICT (user_id) DO UPDATE SET
    full_name = EXCLUDED.full_name, relationship = EXCLUDED.relationship, phone = EXCLUDED.phone,
    email = EXCLUDED.email, address = EXCLUDED.address,
    id_proof_type = EXCLUDED.id_proof_type, id_proof_number = EXCLUDED.id_proof_number;

  IF n IS NULL OR jsonb_typeof(n) = 'null' THEN
    DELETE FROM public.ngo_affiliations WHERE user_id = uid;
  ELSE
    INSERT INTO public.ngo_affiliations (
      user_id, affiliated_member, ngo_name, registration_number, contact_person, phone, email, office_address,
      office_latitude, office_longitude, location_accuracy_m, location_captured_at)
    VALUES (
      uid, coalesce(nullif(n->>'affiliated_member', ''), 'self'), trim(n->>'ngo_name'),
      nullif(trim(n->>'registration_number'), ''), nullif(trim(n->>'contact_person'), ''),
      nullif(trim(n->>'phone'), ''), nullif(trim(n->>'email'), ''), nullif(trim(n->>'office_address'), ''),
      (n->>'office_latitude')::NUMERIC, (n->>'office_longitude')::NUMERIC,
      (n->>'location_accuracy_m')::NUMERIC, (n->>'location_captured_at')::TIMESTAMPTZ)
    ON CONFLICT (user_id) DO UPDATE SET
      affiliated_member = EXCLUDED.affiliated_member, ngo_name = EXCLUDED.ngo_name,
      registration_number = EXCLUDED.registration_number, contact_person = EXCLUDED.contact_person,
      phone = EXCLUDED.phone, email = EXCLUDED.email, office_address = EXCLUDED.office_address,
      office_latitude = EXCLUDED.office_latitude, office_longitude = EXCLUDED.office_longitude,
      location_accuracy_m = EXCLUDED.location_accuracy_m, location_captured_at = EXCLUDED.location_captured_at;
  END IF;

  INSERT INTO public.consent_records (user_id, terms_version, signer_name, signer_role, signature_svg, device_info)
  VALUES (uid, coalesce(c->>'terms_version', 'v1'), trim(c->>'signer_name'),
          coalesce(nullif(c->>'signer_role', ''), 'self'), c->>'signature_svg',
          coalesce(c->'device_info', '{}'::jsonb));

  UPDATE public.profiles SET
    disabilities = v_disabilities,
    disability_notes = nullif(trim(payload->>'disability_notes'), ''),
    phone = coalesce(nullif(trim(payload->>'phone'), ''), phone),
    date_of_birth = coalesce((nullif(payload->>'date_of_birth', ''))::DATE, date_of_birth),
    onboarding_completed = TRUE,
    onboarding_completed_at = NOW()
  WHERE id = uid;

  INSERT INTO public.activity_logs (user_id, activity_type, title, description, metadata)
  VALUES (uid, 'auth', 'Onboarding Completed', 'Disability profile, guardian and signed consent recorded.',
          jsonb_build_object('disabilities', to_jsonb(v_disabilities), 'ngo', n IS NOT NULL AND jsonb_typeof(n) <> 'null'));

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_onboarding(JSONB) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_onboarding(JSONB) FROM anon;
