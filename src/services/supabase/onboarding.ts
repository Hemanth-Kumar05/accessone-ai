import { supabase } from './client';
import { authService } from './auth';
import { profilesService } from './profiles';
import type { Database, DisabilityType, Json, PrimaryAccountType } from '../../types/database';

export type Guardian = Database['public']['Tables']['guardians']['Row'];
export type NgoAffiliation = Database['public']['Tables']['ngo_affiliations']['Row'];

export interface OnboardingPayload {
  account_type: PrimaryAccountType;
  account_holder_name: string;
  assisted_person_name: string;
  assisted_person_udid?: string;
  disabilities: DisabilityType[];
  disability_notes?: string;
  phone?: string;
  date_of_birth?: string;
  language?: string;
  guardian: {
    full_name: string;
    relationship: string;
    phone: string;
    email?: string;
    address?: string;
    id_proof_type?: string;
    id_proof_number?: string;
  };
  ngo: null | {
    affiliated_member: 'self' | 'guardian' | 'both';
    ngo_name: string;
    registration_number?: string;
    contact_person?: string;
    phone?: string;
    email?: string;
    office_address?: string;
    office_latitude?: number;
    office_longitude?: number;
    location_accuracy_m?: number;
    location_captured_at?: string;
  };
  consent: {
    terms_version: string;
    signer_name: string;
    signer_role: 'self' | 'guardian' | 'ngo';
    signature_svg: string;
    device_info?: Record<string, unknown>;
  };
}

const MIGRATION_HINT =
  'The database is missing the onboarding tables. Run supabase/migrations/20261127000000_disability_onboarding.sql in the Supabase SQL Editor.';

export const onboardingService = {
  /**
   * Saves primary guardian/NGO details, assisted person profile, disabilities,
   * and signed consent in one atomic database transaction.
   * Compatible with both the base onboarding migration and the primary-guardian/NGO migration.
   */
  async complete(userId: string, payload: OnboardingPayload): Promise<{ error: string | null }> {
    const { error } = await supabase.rpc('complete_onboarding', { payload: payload as unknown as Json });

    if (error) {
      const missing = /could not find the function|does not exist|schema cache/i.test(error.message);
      if (missing) return { error: MIGRATION_HINT };

      // Legacy DB CHECK constraint only accepts ('self', 'guardian') for signer_role.
      if (payload.consent.signer_role === 'ngo' && /signer_role|check constraint/i.test(error.message)) {
        const compatPayload: OnboardingPayload = {
          ...payload,
          consent: {
            ...payload.consent,
            signer_role: 'guardian',
            device_info: {
              ...(payload.consent.device_info || {}),
              actual_signer_role: 'ngo',
              account_type: payload.account_type,
              account_holder_name: payload.account_holder_name,
            },
          },
        };
        const retry = await supabase.rpc('complete_onboarding', { payload: compatPayload as unknown as Json });
        if (retry.error) return { error: retry.error.message };
      } else {
        return { error: error.message };
      }
    }

    // Persist primary owner + assisted person fields cleanly on both auth user_metadata and profiles.
    await Promise.all([
      authService.updateUserMetadata({
        account_type: payload.account_type,
        account_holder_name: payload.account_holder_name,
        assisted_person_name: payload.assisted_person_name,
        assisted_person_udid: payload.assisted_person_udid || null,
        guardian_name: payload.guardian.full_name,
        guardian_relationship: payload.guardian.relationship,
        guardian_phone: payload.guardian.phone,
        ngo_name: payload.ngo?.ngo_name || null,
        language: payload.language || 'en-US',
      }),
      profilesService.updateProfile(userId, {
        display_name: payload.assisted_person_name,
        account_type: payload.account_type,
        account_holder_name: payload.account_holder_name,
        assisted_person_name: payload.assisted_person_name,
        assisted_person_udid: payload.assisted_person_udid || null,
        ...(payload.language ? { language: payload.language } : {}),
      }),
    ]);

    return { error: null };
  },

  async getGuardian(userId: string): Promise<Guardian | null> {
    const { data } = await supabase.from('guardians').select('*').eq('user_id', userId).maybeSingle();
    return data ?? null;
  },

  async getNgo(userId: string): Promise<NgoAffiliation | null> {
    const { data } = await supabase.from('ngo_affiliations').select('*').eq('user_id', userId).maybeSingle();
    return data ?? null;
  },

  async updateDisabilities(userId: string, disabilities: DisabilityType[]): Promise<{ error: string | null }> {
    const { error } = await supabase.from('profiles').update({ disabilities }).eq('id', userId);
    if (!error) return { error: null };
    return { error: /column .*disabilities/i.test(error.message) ? MIGRATION_HINT : error.message };
  },
};
