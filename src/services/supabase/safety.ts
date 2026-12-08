import { supabase } from './client';
import type { Database, EmergencySosStatus } from '../../types/database';

export type EmergencyContact = Database['public']['Tables']['emergency_contacts']['Row'];
export type SosEvent = Database['public']['Tables']['sos_events']['Row'];

export const safetyService = {
  async getContacts(userId: string): Promise<{ data: EmergencyContact[]; error: Error | null }> {
    try {
      const { data, error } = await supabase
        .from('emergency_contacts')
        .select('*')
        .eq('user_id', userId)
        .order('is_primary', { ascending: false })
        .order('created_at', { ascending: true });
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (err: any) {
      return { data: [], error: err };
    }
  },

  async importOnboardingGuardian(userId: string): Promise<{ data: EmergencyContact | null; error: Error | null }> {
    try {
      const { data: guardian, error: gErr } = await supabase
        .from('guardians')
        .select('full_name, relationship, phone')
        .eq('user_id', userId)
        .maybeSingle();
      if (gErr) throw gErr;
      if (!guardian?.full_name || !guardian?.phone) return { data: null, error: null };

      const { data, error } = await supabase
        .from('emergency_contacts')
        .insert({
          user_id: userId,
          name: guardian.full_name,
          phone: guardian.phone,
          relationship: guardian.relationship || 'Guardian',
          is_primary: true,
        })
        .select('*')
        .single();
      if (error) throw error;
      return { data, error: null };
    } catch (err: any) {
      return { data: null, error: err };
    }
  },

  async addContact(
    userId: string,
    input: { name: string; phone: string; relationship: string; isPrimary: boolean }
  ): Promise<{ data: EmergencyContact | null; error: Error | null }> {
    try {
      if (input.isPrimary) {
        const { error: clearErr } = await supabase
          .from('emergency_contacts')
          .update({ is_primary: false })
          .eq('user_id', userId)
          .eq('is_primary', true);
        if (clearErr) throw clearErr;
      }
      const { data, error } = await supabase
        .from('emergency_contacts')
        .insert({
          user_id: userId,
          name: input.name.trim(),
          phone: input.phone.trim(),
          relationship: input.relationship.trim() || 'Family',
          is_primary: input.isPrimary,
        })
        .select('*')
        .single();
      if (error) throw error;
      return { data, error: null };
    } catch (err: any) {
      return { data: null, error: err };
    }
  },

  async setPrimaryContact(userId: string, contactId: string): Promise<{ error: Error | null }> {
    try {
      const { error: clearErr } = await supabase
        .from('emergency_contacts')
        .update({ is_primary: false })
        .eq('user_id', userId)
        .eq('is_primary', true);
      if (clearErr) throw clearErr;
      const { error } = await supabase
        .from('emergency_contacts')
        .update({ is_primary: true })
        .eq('user_id', userId)
        .eq('id', contactId);
      if (error) throw error;
      return { error: null };
    } catch (err: any) {
      return { error: err };
    }
  },

  async deleteContact(userId: string, contactId: string): Promise<{ error: Error | null }> {
    try {
      const { error } = await supabase
        .from('emergency_contacts')
        .delete()
        .eq('user_id', userId)
        .eq('id', contactId);
      if (error) throw error;
      return { error: null };
    } catch (err: any) {
      return { error: err };
    }
  },

  async getSosEvents(userId: string, limit = 15): Promise<{ data: SosEvent[]; error: Error | null }> {
    try {
      const { data, error } = await supabase
        .from('sos_events')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (err: any) {
      return { data: [], error: err };
    }
  },

  async recordSosEvent(
    userId: string,
    payload: { latitude: number; longitude: number; status: EmergencySosStatus; contactsNotified: number }
  ): Promise<{ data: SosEvent | null; error: Error | null }> {
    try {
      const { data, error } = await supabase
        .from('sos_events')
        .insert({
          user_id: userId,
          latitude: payload.latitude,
          longitude: payload.longitude,
          status: payload.status,
          contacts_notified: payload.contactsNotified,
        })
        .select('*')
        .single();
      if (error) throw error;
      return { data, error: null };
    } catch (err: any) {
      return { data: null, error: err };
    }
  },

  async getGuardianEmail(userId: string): Promise<string | null> {
    try {
      const { data } = await supabase
        .from('guardians')
        .select('email')
        .eq('user_id', userId)
        .maybeSingle();
      return data?.email || null;
    } catch {
      return null;
    }
  },

  async updateSosStatus(userId: string, eventId: string, status: EmergencySosStatus): Promise<{ error: Error | null }> {
    try {
      const { error } = await supabase
        .from('sos_events')
        .update({ status })
        .eq('user_id', userId)
        .eq('id', eventId);
      if (error) throw error;
      return { error: null };
    } catch (err: any) {
      return { error: err };
    }
  },
};
