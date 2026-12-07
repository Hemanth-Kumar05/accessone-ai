-- ====================================================================
-- AccessOne AI — Primary Guardian / NGO Account & Assisted Person Schema
-- Run once in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to re-run (idempotent).
-- ====================================================================

-- 1. Profiles: primary account owner (guardian or ngo) + assisted person details
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'guardian',
  ADD COLUMN IF NOT EXISTS account_holder_name TEXT,
  ADD COLUMN IF NOT EXISTS assisted_person_name TEXT,
  ADD COLUMN IF NOT EXISTS assisted_person_udid TEXT;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_account_type_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_account_type_check
  CHECK (account_type IN ('guardian', 'ngo'));

-- 2. Consent records: allow 'ngo' as signer_role alongside 'guardian' and 'self'
ALTER TABLE public.consent_records DROP CONSTRAINT IF EXISTS consent_records_signer_role_check;
ALTER TABLE public.consent_records ADD CONSTRAINT consent_records_signer_role_check
  CHECK (signer_role IN ('self', 'guardian', 'ngo'));

-- 3. Update auth signup trigger to persist primary Guardian/NGO metadata
CREATE OR REPLACE FUNCTION public.handle_new_user_registration()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  extracted_name TEXT;
  v_account_type TEXT;
  v_holder_name TEXT;
  v_lang TEXT;
BEGIN
  v_account_type := CASE
    WHEN lower(coalesce(NEW.raw_user_meta_data->>'account_type', '')) = 'ngo' THEN 'ngo'
    ELSE 'guardian'
  END;

  v_holder_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'account_holder_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'ngo_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'display_name'), ''),
    split_part(NEW.email, '@', 1),
    'Guardian'
  );

  extracted_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'display_name'), ''),
    v_holder_name
  );

  v_lang := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'language'), ''), 'en-US');

  INSERT INTO public.profiles (
    id,
    display_name,
    email,
    account_type,
    account_holder_name,
    preferred_mode,
    font_size,
    high_contrast,
    language,
    tts_voice,
    speech_rate
  ) VALUES (
    NEW.id,
    extracted_name,
    NEW.email,
    v_account_type,
    v_holder_name,
    'dual',
    'std',
    FALSE,
    v_lang,
    'en-US-Neural2-F',
    1.00
  )
  ON CONFLICT (id) DO UPDATE SET
    display_name = COALESCE(NULLIF(EXCLUDED.display_name, ''), public.profiles.display_name),
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    account_type = COALESCE(EXCLUDED.account_type, public.profiles.account_type),
    account_holder_name = COALESCE(NULLIF(EXCLUDED.account_holder_name, ''), public.profiles.account_holder_name),
    updated_at = NOW();

  INSERT INTO public.user_preferences (user_id, sensory_profile)
  VALUES (NEW.id, 'dual')
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.activity_logs (
    user_id,
    activity_type,
    title,
    description,
    metadata
  ) VALUES (
    NEW.id,
    'auth',
    'Primary Account Created',
    CASE
      WHEN v_account_type = 'ngo' THEN 'NGO primary account initialized for assisted user setup.'
      ELSE 'Guardian primary account initialized for assisted user setup.'
    END,
    jsonb_build_object('event', 'user_signup', 'account_type', v_account_type, 'email', NEW.email)
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'handle_new_user_registration encountered error: %', SQLERRM;
    RETURN NEW;
END;
$$;

-- 4. Update atomic onboarding RPC: primary Guardian or NGO first, then Assisted Person details
CREATE OR REPLACE FUNCTION public.complete_onboarding(payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  uid UUID := auth.uid();
  v_account_type TEXT := CASE WHEN lower(coalesce(payload->>'account_type', '')) = 'ngo' THEN 'ngo' ELSE 'guardian' END;
  v_holder_name TEXT := nullif(trim(payload->>'account_holder_name'), '');
  v_assisted_name TEXT := nullif(trim(payload->>'assisted_person_name'), '');
  v_assisted_udid TEXT := nullif(trim(payload->>'assisted_person_udid'), '');
  g JSONB := payload->'guardian';
  n JSONB := payload->'ngo';
  c JSONB := payload->'consent';
  v_disabilities TEXT[];
  v_g_name TEXT;
  v_g_phone TEXT;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT coalesce(array_agg(value), '{}') INTO v_disabilities
  FROM jsonb_array_elements_text(coalesce(payload->'disabilities', '[]'::jsonb));
  IF cardinality(v_disabilities) = 0 THEN
    RAISE EXCEPTION 'Select at least one disability';
  END IF;

  IF v_account_type = 'ngo' AND (n IS NULL OR jsonb_typeof(n) = 'null' OR coalesce(trim(n->>'ngo_name'), '') = '') THEN
    RAISE EXCEPTION 'NGO name is required for an NGO primary account';
  END IF;

  v_g_name := coalesce(nullif(trim(g->>'full_name'), ''), nullif(trim(n->>'contact_person'), ''), nullif(trim(n->>'ngo_name'), ''));
  v_g_phone := coalesce(nullif(trim(g->>'phone'), ''), nullif(trim(n->>'phone'), ''));

  IF v_g_name IS NULL OR v_g_phone IS NULL THEN
    RAISE EXCEPTION 'Primary guardian or NGO coordinator name and phone are required';
  END IF;

  IF c IS NULL OR coalesce(c->>'signature_svg', '') = '' THEN
    RAISE EXCEPTION 'A signed consent is required';
  END IF;

  INSERT INTO public.guardians (user_id, full_name, relationship, phone, email, address, id_proof_type, id_proof_number)
  VALUES (
    uid,
    v_g_name,
    coalesce(nullif(trim(g->>'relationship'), ''), CASE WHEN v_account_type = 'ngo' THEN 'NGO Coordinator' ELSE 'Guardian' END),
    v_g_phone,
    nullif(trim(coalesce(g->>'email', n->>'email')), ''),
    nullif(trim(coalesce(g->>'address', n->>'office_address')), ''),
    nullif(trim(g->>'id_proof_type'), ''),
    nullif(trim(g->>'id_proof_number'), '')
  )
  ON CONFLICT (user_id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    relationship = EXCLUDED.relationship,
    phone = EXCLUDED.phone,
    email = EXCLUDED.email,
    address = EXCLUDED.address,
    id_proof_type = EXCLUDED.id_proof_type,
    id_proof_number = EXCLUDED.id_proof_number;

  IF n IS NULL OR jsonb_typeof(n) = 'null' THEN
    DELETE FROM public.ngo_affiliations WHERE user_id = uid;
  ELSE
    INSERT INTO public.ngo_affiliations (
      user_id, affiliated_member, ngo_name, registration_number, contact_person, phone, email, office_address,
      office_latitude, office_longitude, location_accuracy_m, location_captured_at)
    VALUES (
      uid, coalesce(nullif(n->>'affiliated_member', ''), 'guardian'), trim(n->>'ngo_name'),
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
  VALUES (
    uid,
    coalesce(c->>'terms_version', 'v2'),
    trim(c->>'signer_name'),
    coalesce(nullif(c->>'signer_role', ''), v_account_type),
    c->>'signature_svg',
    coalesce(c->'device_info', '{}'::jsonb)
  );

  UPDATE public.profiles SET
    account_type = v_account_type,
    account_holder_name = coalesce(v_holder_name, v_g_name),
    assisted_person_name = coalesce(v_assisted_name, display_name),
    assisted_person_udid = v_assisted_udid,
    display_name = coalesce(v_assisted_name, display_name),
    disabilities = v_disabilities,
    disability_notes = nullif(trim(payload->>'disability_notes'), ''),
    phone = coalesce(nullif(trim(payload->>'phone'), ''), phone),
    date_of_birth = coalesce((nullif(payload->>'date_of_birth', ''))::DATE, date_of_birth),
    language = coalesce(nullif(trim(payload->>'language'), ''), language),
    onboarding_completed = TRUE,
    onboarding_completed_at = NOW()
  WHERE id = uid;

  INSERT INTO public.activity_logs (user_id, activity_type, title, description, metadata)
  VALUES (
    uid,
    'auth',
    'Guardian/NGO Onboarding Completed',
    'Primary account owner, assisted person disability profile, and signed consent recorded.',
    jsonb_build_object(
      'account_type', v_account_type,
      'disabilities', to_jsonb(v_disabilities),
      'ngo', n IS NOT NULL AND jsonb_typeof(n) <> 'null'
    )
  );

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_onboarding(JSONB) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_onboarding(JSONB) FROM anon;
