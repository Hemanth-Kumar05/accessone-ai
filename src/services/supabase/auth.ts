import { supabase } from './client';
import { User, Session, AuthError } from '@supabase/supabase-js';
import type { PrimaryAccountType } from '../../types/database';

export interface AuthResult {
  user: User | null;
  session: Session | null;
  error: AuthError | null;
}

export interface SignUpPrimaryMetadata {
  account_type: PrimaryAccountType;
  account_holder_name: string;
  contact_name: string;
  primary_phone: string;
  guardian_relationship?: string;
  ngo_name?: string;
  ngo_registration_number?: string;
  language?: string;
}

export const authService = {
  /**
   * Register a new primary Guardian or NGO account with Email and Password.
   * Supabase automatically creates an auth user and triggers `handle_new_user_registration`
   * on the `profiles` and `user_preferences` tables.
   */
  signUp: async (
    email: string,
    password: string,
    metadata: string | SignUpPrimaryMetadata
  ): Promise<AuthResult> => {
    try {
      const normalizedMeta: Record<string, any> =
        typeof metadata === 'string'
          ? {
              account_type: 'guardian',
              account_holder_name: metadata.trim(),
              full_name: metadata.trim(),
              display_name: metadata.trim(),
            }
          : {
              account_type: metadata.account_type,
              account_holder_name: metadata.account_holder_name.trim(),
              full_name: metadata.contact_name.trim(),
              display_name: metadata.account_holder_name.trim(),
              primary_phone: metadata.primary_phone.trim(),
              guardian_relationship: metadata.guardian_relationship?.trim(),
              ngo_name: metadata.ngo_name?.trim(),
              ngo_contact_person: metadata.account_type === 'ngo' ? metadata.contact_name.trim() : undefined,
              ngo_registration_number: metadata.ngo_registration_number?.trim(),
              language: metadata.language || 'en-US',
            };

      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: normalizedMeta,
        },
      });
      return { user: data.user, session: data.session, error };
    } catch (e: any) {
      return { user: null, session: null, error: e };
    }
  },

  /**
   * Update authenticated user's metadata (primary owner / assisted person info).
   */
  updateUserMetadata: async (data: Record<string, any>): Promise<{ user: User | null; error: AuthError | null }> => {
    try {
      const { data: res, error } = await supabase.auth.updateUser({ data });
      return { user: res.user ?? null, error };
    } catch (e: any) {
      return { user: null, error: e };
    }
  },

  /**
   * Sign in an existing user with Email and Password.
   */
  signIn: async (email: string, password: string): Promise<AuthResult> => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      return { user: data.user, session: data.session, error };
    } catch (e: any) {
      return { user: null, session: null, error: e };
    }
  },

  /**
   * Sign out current user and clear local SecureStore session.
   */
  signOut: async (): Promise<{ error: AuthError | null }> => {
    try {
      const { error } = await supabase.auth.signOut();
      return { error };
    } catch (e: any) {
      return { error: e };
    }
  },

  /**
   * Send password reset email to user's registered address.
   */
  resetPasswordForEmail: async (email: string): Promise<{ error: AuthError | null }> => {
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase());
      return { error };
    } catch (e: any) {
      return { error: e };
    }
  },

  /**
   * Update password for the currently logged-in user.
   */
  updatePassword: async (newPassword: string): Promise<{ error: AuthError | null }> => {
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      return { error };
    } catch (e: any) {
      return { error: e };
    }
  },

  /**
   * Retrieve active session from Expo SecureStore.
   */
  getSession: async (): Promise<{ session: Session | null; error: AuthError | null }> => {
    try {
      const { data, error } = await supabase.auth.getSession();
      return { session: data.session, error };
    } catch (e: any) {
      return { session: null, error: e };
    }
  },

  /**
   * Retrieve currently authenticated user.
   */
  getUser: async (): Promise<{ user: User | null; error: AuthError | null }> => {
    try {
      const { data, error } = await supabase.auth.getUser();
      return { user: data.user, error };
    } catch (e: any) {
      return { user: null, error: e };
    }
  },

  /**
   * Listen to authentication state transitions (SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED).
   */
  onAuthStateChange: (callback: (event: string, session: Session | null) => void) => {
    return supabase.auth.onAuthStateChange((event, session) => {
      callback(event, session);
    });
  },
};
