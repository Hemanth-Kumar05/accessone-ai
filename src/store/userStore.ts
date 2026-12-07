import { create } from 'zustand';
import { FontScale } from '../theme/typography';
import * as Haptics from '../utils/haptics';
import { User, Session } from '@supabase/supabase-js';
import { authService, SignUpPrimaryMetadata } from '../services/supabase/auth';
import { profilesService, Profile, ProfileUpdate, UserPreferences } from '../services/supabase/profiles';
import { activityService, ActivityLog } from '../services/supabase/activity';
import { getDeviceTelemetry, DeviceTelemetryData } from '../services/deviceTelemetry';
import { onboardingService, OnboardingPayload } from '../services/supabase/onboarding';
import type { DisabilityType, PrimaryAccountType } from '../types/database';

export type SensoryProfileType = 'vision' | 'hearing' | 'dual' | 'cognitive';
export type HapticIntensityType = 'light' | 'medium' | 'heavy';

interface UserState {
  // Auth state
  session: Session | null;
  user: User | null;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  /** True once the stored session has been checked at app start. */
  isAuthReady: boolean;
  authError: string | null;
  isAuthModalVisible: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;

  // Profile data
  profile: Profile | null;
  userPreferences: UserPreferences | null;
  accountType: PrimaryAccountType;
  accountHolderName: string;
  assistedPersonName: string;
  displayName: string;
  patientName: string; // compatibility alias
  email: string;
  avatarUrl: string | null;
  ttsVoice: string;
  language: string;
  setLanguage: (lang: string) => void;

  // Preferences & Accessibility
  isHighContrast: boolean;
  toggleHighContrast: () => void;
  setHighContrast: (val: boolean) => void;

  fontScale: FontScale;
  setFontScale: (scale: FontScale) => void;
  cycleFontScale: (direction: 'up' | 'down' | 'std') => void;

  speechRate: number;
  setSpeechRate: (rate: number) => void;

  sensoryProfile: SensoryProfileType;
  setSensoryProfile: (profile: SensoryProfileType) => void;

  hapticIntensity: HapticIntensityType;
  setHapticIntensity: (intensity: HapticIntensityType) => void;

  reduceMotion: boolean;
  toggleReduceMotion: () => void;

  // Dashboard & Telemetry State
  recentActivities: ActivityLog[];
  isLoadingActivities: boolean;
  telemetry: DeviceTelemetryData;
  isRefreshingDashboard: boolean;

  // Onboarding / disability profile
  refreshProfile: () => Promise<void>;
  completeOnboarding: (payload: OnboardingPayload) => Promise<{ success: boolean; error?: string }>;
  setDisabilities: (disabilities: DisabilityType[]) => Promise<{ success: boolean; error?: string }>;

  // Actions
  initializeAuth: () => Promise<void>;
  refreshDashboardData: () => Promise<void>;
  loadRecentActivities: () => Promise<void>;
  loadDeviceTelemetry: () => Promise<void>;

  signIn: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  signUp: (
    email: string,
    password: string,
    metadata: string | SignUpPrimaryMetadata
  ) => Promise<{ success: boolean; error?: string; message?: string }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ success: boolean; error?: string }>;
  updateUserProfile: (updates: ProfileUpdate) => Promise<{ success: boolean; error?: string }>;
  updateSensoryPreferences: (type: 'visual' | 'hearing' | 'speech', key: string, value: any) => Promise<void>;
}

const SCALE_CYCLE: FontScale[] = ['sm', 'std', 'lg', 'xl'];

function deriveIdentity(profile: Profile | null | undefined, user: User | null | undefined) {
  const meta = (user?.user_metadata || {}) as Record<string, any>;
  const accountType: PrimaryAccountType =
    profile?.account_type === 'ngo' || meta.account_type === 'ngo' ? 'ngo' : 'guardian';
  const accountHolderName =
    profile?.account_holder_name ||
    meta.account_holder_name ||
    meta.ngo_name ||
    meta.full_name ||
    meta.display_name ||
    profile?.display_name ||
    user?.email ||
    'Guardian';
  const assistedPersonName =
    profile?.assisted_person_name ||
    meta.assisted_person_name ||
    (profile?.onboarding_completed ? profile.display_name : '') ||
    '';
  const displayName = assistedPersonName || accountHolderName || 'Guest Patient';
  return { accountType, accountHolderName, assistedPersonName, displayName };
}

const defaultTelemetry: DeviceTelemetryData = {
  batteryLevel: null,
  batteryState: 'Not Available',
  cameraPermission: 'Not Determined',
  micPermission: 'Not Determined',
  networkType: 'Online',
  isConnected: true,
  bluetoothStatus: 'Not Available',
  neuralEngineStatus: 'Not Available',
  lastSyncAt: 'Never',
};

export const useUserStore = create<UserState>((set, get) => ({
  // Auth defaults
  session: null,
  user: null,
  isAuthenticated: false,
  isAuthLoading: true,
  isAuthReady: false,
  authError: null,
  isAuthModalVisible: false,
  openAuthModal: () => set({ isAuthModalVisible: true }),
  closeAuthModal: () => set({ isAuthModalVisible: false, authError: null }),

  // Profile defaults
  profile: null,
  userPreferences: null,
  accountType: 'guardian',
  accountHolderName: '',
  assistedPersonName: '',
  displayName: 'Guest Patient',
  patientName: 'Guest Patient',
  email: '',
  avatarUrl: null,
  ttsVoice: 'en-US-Neural2-F',
  language: 'en-US',
  setLanguage: (lang) => {
    const nextLang = lang || 'en-US';
    if (get().language === nextLang) return;
    try {
      Haptics.selectionAsync();
    } catch {}
    set({ language: nextLang });
    const user = get().user;
    if (user?.id) {
      profilesService.updateProfile(user.id, { language: nextLang }).catch(() => {});
    }
  },

  // Accessibility defaults
  isHighContrast: false,
  toggleHighContrast: () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {}
    const nextVal = !get().isHighContrast;
    set({ isHighContrast: nextVal });

    const user = get().user;
    if (user?.id) {
      profilesService.updateProfile(user.id, { high_contrast: nextVal });
    }
  },
  setHighContrast: (val) => {
    if (get().isHighContrast === val) return;
    set({ isHighContrast: val });
    const user = get().user;
    if (user?.id) {
      profilesService.updateProfile(user.id, { high_contrast: val });
    }
  },

  fontScale: 'std',
  setFontScale: (scale) => {
    if (get().fontScale === scale) return;
    try {
      Haptics.selectionAsync();
    } catch {}
    set({ fontScale: scale });
    const user = get().user;
    if (user?.id) {
      profilesService.updateProfile(user.id, { font_size: scale });
    }
  },
  cycleFontScale: (direction) => {
    try {
      Haptics.selectionAsync();
    } catch {}
    let nextScale: FontScale = 'std';
    if (direction !== 'std') {
      const current = get().fontScale;
      const currentIndex = SCALE_CYCLE.indexOf(current);
      if (direction === 'up') {
        const nextIndex = Math.min(SCALE_CYCLE.length - 1, currentIndex + 1);
        nextScale = SCALE_CYCLE[nextIndex];
      } else {
        const nextIndex = Math.max(0, currentIndex - 1);
        nextScale = SCALE_CYCLE[nextIndex];
      }
    }
    if (get().fontScale === nextScale) return;
    set({ fontScale: nextScale });
    const user = get().user;
    if (user?.id) {
      profilesService.updateProfile(user.id, { font_size: nextScale });
    }
  },

  speechRate: 1.0,
  setSpeechRate: (rate) => {
    if (get().speechRate === rate) return;
    set({ speechRate: rate });
    const user = get().user;
    if (user?.id) {
      profilesService.updateProfile(user.id, { speech_rate: rate });
    }
  },

  sensoryProfile: 'dual',
  setSensoryProfile: (profile) => {
    if (get().sensoryProfile === profile) return;
    try {
      Haptics.selectionAsync();
    } catch {}
    set({ sensoryProfile: profile });
    const user = get().user;
    if (user?.id) {
      profilesService.updateProfile(user.id, { preferred_mode: profile });
      profilesService.updatePreferences(user.id, { sensory_profile: profile });
    }
  },

  hapticIntensity: 'medium',
  setHapticIntensity: (intensity) => {
    set({ hapticIntensity: intensity });
    const user = get().user;
    if (user?.id) {
      get().updateSensoryPreferences('hearing', 'vibration_intensity', intensity);
    }
  },

  reduceMotion: false,
  toggleReduceMotion: () => {
    const nextVal = !get().reduceMotion;
    set({ reduceMotion: nextVal });
    const user = get().user;
    if (user?.id) {
      get().updateSensoryPreferences('visual', 'reduce_motion', nextVal);
    }
  },

  // Dashboard & Telemetry State
  recentActivities: [],
  isLoadingActivities: false,
  telemetry: defaultTelemetry,
  isRefreshingDashboard: false,

  // 1. Session Restoration & Auth Listener
  initializeAuth: async () => {
    set({ isAuthLoading: true });
    try {
      const { session, error } = await authService.getSession();
      if (error || !session) {
        set({
          session: null,
          user: null,
          isAuthenticated: false,
          isAuthLoading: false,
          isAuthReady: true,
        });
        get().loadDeviceTelemetry();
      } else {
      const user = session.user;
      const fallbackHolder =
        user.user_metadata?.account_holder_name ||
        user.user_metadata?.display_name ||
        user.user_metadata?.full_name ||
        'Guardian';
      const { data: profile } = await profilesService.ensureProfile(
        user.id,
        user.email || null,
        fallbackHolder
      );

      const { data: preferences } = await profilesService.getPreferences(user.id);
      const identity = deriveIdentity(profile, user);

      set({
        session,
        user,
        profile,
        userPreferences: preferences,
        isAuthenticated: true,
        ...identity,
        patientName: identity.displayName,
        email: profile?.email || user.email || '',
        avatarUrl: profile?.avatar_url || null,
        fontScale: profile?.font_size || 'std',
        isHighContrast: profile?.high_contrast || false,
        sensoryProfile: profile?.preferred_mode || 'dual',
        speechRate: profile?.speech_rate || 1.0,
        ttsVoice: profile?.tts_voice || 'en-US-Neural2-F',
        language: profile?.language || user.user_metadata?.language || 'en-US',
        isAuthLoading: false,
      });

      // Load dashboard data in background
      get().refreshDashboardData();
      }
    } catch {
      set({ isAuthLoading: false });
    }
    set({ isAuthReady: true });

    // Subscribe to ongoing auth state transitions
    authService.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        set({
          session: null,
          user: null,
          profile: null,
          userPreferences: null,
          isAuthenticated: false,
          accountType: 'guardian',
          accountHolderName: '',
          assistedPersonName: '',
          displayName: 'Guest Patient',
          patientName: 'Guest Patient',
          email: '',
          avatarUrl: null,
          fontScale: 'std',
          isHighContrast: false,
          sensoryProfile: 'dual',
          speechRate: 1.0,
          recentActivities: [],
        });
        get().loadDeviceTelemetry();
      } else if (session?.user) {
        const u = session.user;
        const fallbackHolder =
          u.user_metadata?.account_holder_name ||
          u.user_metadata?.display_name ||
          u.user_metadata?.full_name ||
          'Guardian';
        const { data: p } = await profilesService.ensureProfile(
          u.id,
          u.email || null,
          fallbackHolder
        );
        const { data: pref } = await profilesService.getPreferences(u.id);
        const identity = deriveIdentity(p, u);

        set({
          session,
          user: u,
          profile: p,
          userPreferences: pref,
          isAuthenticated: true,
          ...identity,
          patientName: identity.displayName,
          email: p?.email || u.email || '',
          fontScale: p?.font_size || 'std',
          isHighContrast: p?.high_contrast || false,
          sensoryProfile: p?.preferred_mode || 'dual',
          speechRate: p?.speech_rate || 1.0,
          language: p?.language || u.user_metadata?.language || get().language,
        });
        get().refreshDashboardData();
      }
    });
  },

  // 2. Fetch Recent Activities from activity_logs
  loadRecentActivities: async () => {
    const user = get().user;
    if (!user?.id) {
      set({ recentActivities: [], isLoadingActivities: false });
      return;
    }

    set({ isLoadingActivities: true });
    const { data } = await activityService.getRecentActivities(user.id, 10);
    set({
      recentActivities: data || [],
      isLoadingActivities: false,
    });
  },

  // 3. Fetch Actual Device Telemetry
  loadDeviceTelemetry: async () => {
    const telemetry = await getDeviceTelemetry();
    set({ telemetry });
  },

  // 4. Refresh Entire Dashboard
  refreshDashboardData: async () => {
    set({ isRefreshingDashboard: true });
    await Promise.all([
      get().loadDeviceTelemetry(),
      get().loadRecentActivities(),
    ]);
    set({ isRefreshingDashboard: false });
  },

  refreshProfile: async () => {
    const user = get().user;
    if (!user?.id) return;
    const [{ data }, { user: latestUser }] = await Promise.all([
      profilesService.getProfile(user.id),
      authService.getUser(),
    ]);
    const activeUser = latestUser || user;
    if (data) {
      const identity = deriveIdentity(data, activeUser);
      set({
        user: activeUser,
        profile: data,
        ...identity,
        patientName: identity.displayName,
        language: data.language || get().language,
      });
    }
  },

  completeOnboarding: async (payload) => {
    const user = get().user;
    if (!user?.id) return { success: false, error: 'Not signed in.' };
    const { error } = await onboardingService.complete(user.id, payload);
    if (error) return { success: false, error };
    await get().refreshProfile();
    get().refreshDashboardData();
    return { success: true };
  },

  setDisabilities: async (disabilities) => {
    const user = get().user;
    if (!user?.id) return { success: false, error: 'Not signed in.' };
    if (!disabilities.length) return { success: false, error: 'Select at least one disability.' };
    const { error } = await onboardingService.updateDisabilities(user.id, disabilities);
    if (error) return { success: false, error };
    await get().refreshProfile();
    return { success: true };
  },

  // 6. User Sign In
  signIn: async (email: string, password: string) => {
    set({ isAuthLoading: true, authError: null });
    const { user, session, error } = await authService.signIn(email, password);

    if (error || !user) {
      const errMsg = error?.message || 'Authentication failed. Please check credentials.';
      set({ isAuthLoading: false, authError: errMsg });
      return { success: false, error: errMsg };
    }

    const fallbackHolder =
      user.user_metadata?.account_holder_name ||
      user.user_metadata?.display_name ||
      user.user_metadata?.full_name ||
      'Guardian';
    const { data: profile } = await profilesService.ensureProfile(
      user.id,
      user.email || null,
      fallbackHolder
    );
    const { data: preferences } = await profilesService.getPreferences(user.id);
    const identity = deriveIdentity(profile, user);

    set({
      session,
      user,
      profile,
      userPreferences: preferences,
      isAuthenticated: true,
      ...identity,
      patientName: identity.displayName,
      email: profile?.email || user.email || '',
      avatarUrl: profile?.avatar_url || null,
      fontScale: profile?.font_size || 'std',
      isHighContrast: profile?.high_contrast || false,
      sensoryProfile: profile?.preferred_mode || 'dual',
      speechRate: profile?.speech_rate || 1.0,
      ttsVoice: profile?.tts_voice || 'en-US-Neural2-F',
      language: profile?.language || user.user_metadata?.language || 'en-US',
      isAuthLoading: false,
      isAuthModalVisible: false,
      authError: null,
    });

    get().refreshDashboardData();
    return { success: true };
  },

  // 7. User Registration (Guardian or NGO Primary Account)
  signUp: async (email: string, password: string, metadata: string | SignUpPrimaryMetadata) => {
    set({ isAuthLoading: true, authError: null });
    const { user, session, error } = await authService.signUp(email, password, metadata);

    if (error) {
      set({ isAuthLoading: false, authError: error.message });
      return { success: false, error: error.message };
    }

    const holderName =
      typeof metadata === 'string' ? metadata.trim() : metadata.account_holder_name.trim();

    if (session && user) {
      const { data: profile } = await profilesService.ensureProfile(user.id, email, holderName);
      const identity = deriveIdentity(profile, user);
      set({
        session,
        user,
        profile,
        isAuthenticated: true,
        ...identity,
        patientName: identity.displayName,
        email,
        language: (typeof metadata !== 'string' && metadata.language) || profile?.language || get().language,
        isAuthLoading: false,
        isAuthModalVisible: false,
        authError: null,
      });
      get().refreshDashboardData();
      return { success: true };
    }

    set({ isAuthLoading: false });
    return {
      success: true,
      message: 'Primary Guardian/NGO account created! Please verify your email, then sign in to register the assisted person.',
    };
  },

  // 8. Sign Out
  signOut: async () => {
    set({ isAuthLoading: true });
    await authService.signOut();
    set({
      session: null,
      user: null,
      profile: null,
      userPreferences: null,
      isAuthenticated: false,
      accountType: 'guardian',
      accountHolderName: '',
      assistedPersonName: '',
      displayName: 'Guest Patient',
      patientName: 'Guest Patient',
      email: '',
      avatarUrl: null,
      fontScale: 'std',
      isHighContrast: false,
      sensoryProfile: 'dual',
      speechRate: 1.0,
      recentActivities: [],
      isAuthLoading: false,
    });
    get().loadDeviceTelemetry();
  },

  // 9. Password Reset
  resetPassword: async (email: string) => {
    const { error } = await authService.resetPasswordForEmail(email);
    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  },

  // 10. Update Profile
  updateUserProfile: async (updates: ProfileUpdate) => {
    const user = get().user;
    if (!user?.id) {
      return { success: false, error: 'User is not authenticated' };
    }

    const { data, error } = await profilesService.updateProfile(user.id, updates);
    if (error || !data) {
      return { success: false, error: error?.message || 'Failed to update profile' };
    }

    if (updates.assisted_person_name || updates.display_name || updates.account_holder_name) {
      await authService.updateUserMetadata({
        ...(updates.assisted_person_name ? { assisted_person_name: updates.assisted_person_name } : {}),
        ...(updates.account_holder_name ? { account_holder_name: updates.account_holder_name } : {}),
      });
    }

    const identity = deriveIdentity(data, get().user);
    set({
      profile: data,
      ...identity,
      patientName: identity.displayName,
      email: data.email || get().email,
      avatarUrl: data.avatar_url,
      fontScale: data.font_size,
      isHighContrast: data.high_contrast,
      sensoryProfile: data.preferred_mode,
      speechRate: data.speech_rate,
      ttsVoice: data.tts_voice,
      language: data.language,
    });

    return { success: true };
  },

  // 11. Update Granular User Preferences (JSON fields)
  updateSensoryPreferences: async (type, key, value) => {
    const user = get().user;
    if (!user?.id) return;

    const currentPrefs = (get().userPreferences || {}) as Record<string, any>;
    const fieldName = `${type}_preferences`;
    const currentSub = (currentPrefs[fieldName] as Record<string, any>) || {};

    // Don't update if value hasn't changed
    if (currentSub[key] === value) return;

    const updatedSub = { ...currentSub, [key]: value };
    const { data } = await profilesService.updatePreferences(user.id, {
      [fieldName]: updatedSub,
    });

    if (data) {
      set({ userPreferences: data });
    }
  },
}));
