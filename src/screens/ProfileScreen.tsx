import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
} from 'react-native';
import {
  Sliders,
  Eye,
  Ear,
  Brain,
  Layers,
  Contrast,
  Volume2,
  Vibrate,
  CheckCircle2,
  User,
  LogOut,
  LogIn,
  Edit2,
  Save,
  ShieldCheck,
  Mic,
  Sparkles,
  Globe,
} from 'lucide-react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { useUserStore, SensoryProfileType } from '../store/userStore';
import { DisabilityProfileCard } from '../components/onboarding/DisabilityProfileCard';
import { APP_LANGUAGES, normalizeAppLanguage, useT } from '../i18n/translations';

export const ProfileScreen: React.FC = () => {
  const { colors, fontScale, scaleFont, isHighContrast, toggleHighContrast, setFontScale } = useAppTheme();
  const { t } = useT();
  const language = useUserStore((s) => s.language);
  const setLanguage = useUserStore((s) => s.setLanguage);
  const activeLang = normalizeAppLanguage(language);

  const user = useUserStore((s) => s.user);
  const isAuthenticated = useUserStore((s) => s.isAuthenticated);
  const accountType = useUserStore((s) => s.accountType);
  const accountHolderName = useUserStore((s) => s.accountHolderName);
  const displayName = useUserStore((s) => s.displayName);
  const email = useUserStore((s) => s.email);
  const signOut = useUserStore((s) => s.signOut);
  const updateUserProfile = useUserStore((s) => s.updateUserProfile);

  const sensoryProfile = useUserStore((s) => s.sensoryProfile);
  const setSensoryProfile = useUserStore((s) => s.setSensoryProfile);
  const speechRate = useUserStore((s) => s.speechRate);
  const setSpeechRate = useUserStore((s) => s.setSpeechRate);
  const ttsVoice = useUserStore((s) => s.ttsVoice);
  const hapticIntensity = useUserStore((s) => s.hapticIntensity);
  const setHapticIntensity = useUserStore((s) => s.setHapticIntensity);
  const reduceMotion = useUserStore((s) => s.reduceMotion);
  const toggleReduceMotion = useUserStore((s) => s.toggleReduceMotion);

  const primaryOwnerLabel = accountHolderName || displayName;

  // Edit Primary Account Owner Name State
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(primaryOwnerLabel);
  const [isSavingName, setIsSavingName] = useState(false);
  const [nameSaveSuccess, setNameSaveSuccess] = useState(false);

  const getInitials = (name: string): string => {
    if (!name || name === 'Guest Patient') return 'GP';
    const parts = name.trim().split(' ');
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  const handleSaveName = async () => {
    if (!nameInput.trim()) return;
    setIsSavingName(true);
    setNameSaveSuccess(false);

    const res = await updateUserProfile({ account_holder_name: nameInput.trim() });
    setIsSavingName(false);
    if (res.success) {
      setIsEditingName(false);
      setNameSaveSuccess(true);
      setTimeout(() => setNameSaveSuccess(false), 3000);
    } else {
      Alert.alert('Update Failed', res.error || 'Could not update primary account name.');
    }
  };

  const handleSignOut = () => {
    Alert.alert(
      'Sign Out of AccessOne',
      'Are you sure you want to log out? Local sensory adjustments will revert to defaults until you log back in.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: async () => {
            await signOut();
          },
        },
      ]
    );
  };

  const voiceOptions = [
    { id: 'en-US-Neural2-F', label: 'Natural Female', tag: 'Fast / Clear' },
    { id: 'en-US-Neural2-M', label: 'Natural Male', tag: 'Deep / Resonant' },
    { id: 'en-US-Wavenet-D', label: 'Neutral', tag: 'Even / Calm' },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      {/* 1. Header Context */}
      <View style={styles.headerBlock}>
        <View style={styles.headerTopBadge}>
          <View style={[styles.pulseDot, { backgroundColor: colors.primary }]} />
          <Text style={[styles.profileTag, { color: colors.primary, fontSize: scaleFont(11) }]}>
            YOUR PROFILE
          </Text>
        </View>
        <Text style={[styles.screenHeading, { color: colors.text, fontSize: scaleFont(22) }]}>
          Accessibility & Settings
        </Text>
        <Text style={[styles.screenSubtitle, { color: colors.textSecondary, fontSize: scaleFont(13) }]}>
          Manage your disability profile, guardian, display and voice preferences.
        </Text>
      </View>

      {/* 2. Primary Guardian / NGO Account Owner Card (Supabase Connected) */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.accountHeaderRow}>
          <View style={styles.accountLeft}>
            <View style={[styles.avatarBadge, { backgroundColor: colors.primaryContainer }]}>
              <Text style={[styles.avatarInitials, { color: colors.onPrimary, fontSize: scaleFont(16) }]}>
                {getInitials(primaryOwnerLabel)}
              </Text>
            </View>
            <View style={styles.accountDetails}>
              <View style={styles.statusBadgeRow}>
                <View
                  style={[
                    styles.statusPill,
                    {
                      backgroundColor: isAuthenticated ? '#DCFCE7' : '#FEF3C7',
                      borderColor: isAuthenticated ? '#86EFAC' : '#FDE68A',
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: isAuthenticated ? '#16A34A' : '#D97706' },
                    ]}
                  />
                  <Text
                    style={[
                      styles.statusPillText,
                      {
                        color: isAuthenticated ? '#15803D' : '#B45309',
                        fontSize: scaleFont(10),
                      },
                    ]}
                  >
                    {isAuthenticated
                      ? accountType === 'ngo'
                        ? 'NGO PRIMARY ACCOUNT'
                        : 'GUARDIAN PRIMARY ACCOUNT'
                      : 'OFFLINE GUEST MODE'}
                  </Text>
                </View>
              </View>

              {!isEditingName ? (
                <View style={styles.nameRow}>
                  <Text style={[styles.accountName, { color: colors.text, fontSize: scaleFont(17) }]}>
                    {primaryOwnerLabel}
                  </Text>
                  {isAuthenticated && (
                    <TouchableOpacity
                      onPress={() => {
                        setNameInput(primaryOwnerLabel);
                        setIsEditingName(true);
                      }}
                      style={styles.editNameBtn}
                      accessibilityLabel="Edit primary account holder name"
                      accessibilityRole="button"
                    >
                      <Edit2 size={14} color={colors.primary} />
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <View style={styles.editNameInputRow}>
                  <TextInput
                    style={[
                      styles.nameTextInput,
                      { color: colors.text, borderColor: colors.primary, fontSize: scaleFont(14) },
                    ]}
                    value={nameInput}
                    onChangeText={setNameInput}
                    autoFocus
                    accessibilityLabel="Edit display name input"
                  />
                  <TouchableOpacity
                    style={[styles.saveNameBtn, { backgroundColor: colors.primary }]}
                    onPress={handleSaveName}
                    disabled={isSavingName}
                    accessibilityLabel="Save display name to database"
                    accessibilityRole="button"
                  >
                    {isSavingName ? (
                      <ActivityIndicator size="small" color={colors.onPrimary} />
                    ) : (
                      <Save size={14} color={colors.onPrimary} />
                    )}
                  </TouchableOpacity>
                </View>
              )}

              <Text style={[styles.accountEmail, { color: colors.textSecondary, fontSize: scaleFont(12) }]}>
                {email || 'No account synced. Changes saved locally.'}
              </Text>
            </View>
          </View>

          {/* Sign In or Sign Out Action */}
          <TouchableOpacity
              style={[styles.authActionBtn, { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' }]}
              onPress={handleSignOut}
              accessibilityLabel="Sign out of AccessOne"
              accessibilityRole="button"
            >
              <LogOut size={16} color="#DC2626" />
              <Text style={[styles.authActionText, { color: '#DC2626', fontSize: scaleFont(11) }]}>
                Sign Out
              </Text>
            </TouchableOpacity>
        </View>

        {nameSaveSuccess && (
          <View style={[styles.saveSuccessBanner, { backgroundColor: '#DCFCE7' }]}>
            <CheckCircle2 size={14} color="#15803D" />
            <Text style={[styles.saveSuccessText, { color: '#15803D', fontSize: scaleFont(11) }]}>
              Profile name updated and synced to database!
            </Text>
          </View>
        )}
      </View>

      {/* Disability profile, guardian and NGO (from onboarding) */}
      <DisabilityProfileCard />

      {/* App Language Selection (English / Hindi / Punjabi) */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.cardHeaderRow}>
          <View style={styles.settingIconGroup}>
            <Globe size={18} color={colors.primary} />
            <Text style={[styles.cardHeading, { color: colors.text, fontSize: scaleFont(15) }]}>
              {t('settingsLanguageTitle')}
            </Text>
          </View>
          <Text style={[styles.speedRateTag, { color: colors.primary, fontSize: scaleFont(12) }]}>
            {APP_LANGUAGES.find((l) => l.code === activeLang)?.nativeLabel}
          </Text>
        </View>

        <Text style={[styles.settingDesc, { color: colors.textSecondary, fontSize: scaleFont(12) }]}>
          {t('settingsLanguageSub')}
        </Text>

        <View style={styles.speedButtonsRow}>
          {APP_LANGUAGES.map((langOpt) => {
            const isSelected = activeLang === langOpt.code;
            return (
              <TouchableOpacity
                key={langOpt.code}
                style={[
                  styles.speedSelectBtn,
                  isSelected
                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                    : { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border },
                ]}
                onPress={() => setLanguage(langOpt.code)}
                accessibilityLabel={`Select language ${langOpt.label} (${langOpt.nativeLabel})`}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
              >
                <Text
                  style={[
                    styles.speedSelectBtnText,
                    {
                      color: isSelected ? colors.onPrimary : colors.text,
                      fontWeight: isSelected ? '700' : '500',
                      fontSize: scaleFont(13),
                    },
                  ]}
                >
                  {langOpt.nativeLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* 4. Display & Typography Preferences */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.cardHeaderRow}>
          <Text style={[styles.cardHeading, { color: colors.text, fontSize: scaleFont(15) }]}>
            {t('settingsDisplayTitle')}
          </Text>
        </View>

        {/* Font Scale Selection */}
        <View style={styles.settingItem}>
          <View style={styles.settingItemLabelRow}>
            <Text style={[styles.settingLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
              Base Typography Scale
            </Text>
            <View style={[styles.scalePill, { backgroundColor: colors.primaryFixed }]}>
              <Text style={[styles.scalePillText, { color: colors.onPrimaryFixed, fontSize: scaleFont(11) }]}>
                {fontScale.toUpperCase()} ({fontScale === 'sm' ? '0.9x' : fontScale === 'std' ? '1.0x' : fontScale === 'lg' ? '1.15x' : '1.3x'})
              </Text>
            </View>
          </View>

          <View style={styles.scaleButtonsRow}>
            {(['sm', 'std', 'lg', 'xl'] as const).map((scale) => (
              <TouchableOpacity
                key={scale}
                style={[
                  styles.scaleBtn,
                  fontScale === scale
                    ? { backgroundColor: colors.primary }
                    : { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border },
                ]}
                onPress={() => setFontScale(scale)}
                accessibilityLabel={`Set font size to ${scale}`}
                accessibilityRole="button"
              >
                <Text
                  style={[
                    styles.scaleBtnText,
                    {
                      color: fontScale === scale ? colors.onPrimary : colors.text,
                      fontWeight: fontScale === scale ? '700' : '500',
                    },
                  ]}
                >
                  {scale === 'sm' ? 'Small' : scale === 'std' ? 'Standard' : scale === 'lg' ? 'Large' : 'XL'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* High Contrast Mode Switch */}
        <View style={[styles.contrastSwitchRow, { borderTopColor: colors.border }]}>
          <View style={styles.switchLabelCol}>
            <View style={styles.switchTitleRow}>
              <Contrast size={16} color={colors.primary} />
              <Text style={[styles.settingLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                High-Contrast Black Mode
              </Text>
            </View>
            <Text style={[styles.switchSub, { color: colors.textMuted, fontSize: scaleFont(11) }]}>
              True #000000 black background with #FFFFFF text and #1ABC9C teal accents
            </Text>
          </View>

          <TouchableOpacity
            style={[
              styles.switchPill,
              {
                backgroundColor: isHighContrast ? colors.primary : colors.surfaceContainerHigh,
              },
            ]}
            onPress={toggleHighContrast}
            accessibilityLabel={`Toggle high contrast mode. Currently ${isHighContrast ? 'enabled' : 'disabled'}`}
            accessibilityRole="switch"
            accessibilityState={{ checked: isHighContrast }}
          >
            <Text
              style={[
                styles.switchPillText,
                { color: isHighContrast ? colors.onPrimary : colors.text, fontSize: scaleFont(12) },
              ]}
            >
              {isHighContrast ? 'ON' : 'OFF'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Reduce Motion Mode Switch */}
        <View style={[styles.contrastSwitchRow, { borderTopColor: colors.border }]}>
          <View style={styles.switchLabelCol}>
            <View style={styles.switchTitleRow}>
              <Sparkles size={16} color={colors.primary} />
              <Text style={[styles.settingLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                Reduce Motion & Animations
              </Text>
            </View>
            <Text style={[styles.switchSub, { color: colors.textMuted, fontSize: scaleFont(11) }]}>
              Minimizes UI transitions and prevents vestibular sensitivity triggers
            </Text>
          </View>

          <TouchableOpacity
            style={[
              styles.switchPill,
              {
                backgroundColor: reduceMotion ? colors.primary : colors.surfaceContainerHigh,
              },
            ]}
            onPress={toggleReduceMotion}
            accessibilityLabel={`Toggle reduce motion. Currently ${reduceMotion ? 'enabled' : 'disabled'}`}
            accessibilityRole="switch"
            accessibilityState={{ checked: reduceMotion }}
          >
            <Text
              style={[
                styles.switchPillText,
                { color: reduceMotion ? colors.onPrimary : colors.text, fontSize: scaleFont(12) },
              ]}
            >
              {reduceMotion ? 'ON' : 'OFF'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 5. Text-to-Speech (TTS) Voice Engine */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.cardHeaderRow}>
          <View style={styles.settingIconGroup}>
            <Volume2 size={18} color={colors.primary} />
            <Text style={[styles.cardHeading, { color: colors.text, fontSize: scaleFont(15) }]}>
              Speech Rate & Audio Voice Engine
            </Text>
          </View>
          <Text style={[styles.speedRateTag, { color: colors.primary, fontSize: scaleFont(12) }]}>
            {speechRate}x
          </Text>
        </View>

        <Text style={[styles.settingDesc, { color: colors.textSecondary, fontSize: scaleFont(12) }]}>
          Configures the vocal speed for Vision readouts and Sign Bridge vocalization.
        </Text>

        <View style={styles.speedButtonsRow}>
          {[0.85, 1.0, 1.25, 1.5].map((rate) => (
            <TouchableOpacity
              key={rate}
              style={[
                styles.speedSelectBtn,
                speechRate === rate
                  ? { backgroundColor: colors.primary }
                  : { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border },
              ]}
              onPress={() => setSpeechRate(rate)}
              accessibilityLabel={`Set speech rate to ${rate}x`}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.speedSelectBtnText,
                  {
                    color: speechRate === rate ? colors.onPrimary : colors.text,
                    fontWeight: speechRate === rate ? '700' : '500',
                  },
                ]}
              >
                {rate}x
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Voice Selection */}
        <View style={[styles.contrastSwitchRow, { borderTopColor: colors.border, marginTop: 4 }]}>
          <View style={styles.switchLabelCol}>
            <View style={styles.switchTitleRow}>
              <Mic size={16} color={colors.primary} />
              <Text style={[styles.settingLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                Neural TTS Voice Profile
              </Text>
            </View>
            <Text style={[styles.switchSub, { color: colors.textMuted, fontSize: scaleFont(11) }]}>
              {voiceOptions.find((v) => v.id === ttsVoice)?.label || 'Natural Female'} ({voiceOptions.find((v) => v.id === ttsVoice)?.tag})
            </Text>
          </View>

          <View style={styles.voiceSelectRow}>
            {voiceOptions.map((v) => {
              const isSelected = ttsVoice === v.id;
              return (
                <TouchableOpacity
                  key={v.id}
                  style={[
                    styles.voiceBtn,
                    isSelected
                      ? { backgroundColor: colors.primary }
                      : { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border },
                  ]}
                  onPress={() => updateUserProfile({ tts_voice: v.id })}
                  accessibilityLabel={`Select voice profile ${v.label}`}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.voiceBtnText,
                      { color: isSelected ? colors.onPrimary : colors.text, fontSize: scaleFont(11) },
                    ]}
                  >
                    {v.label.split(' ')[1]}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>

      {/* 6. Sensory Haptics Feedback */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {/* Haptic Intensity */}
        <View style={[styles.contrastSwitchRow, { borderTopWidth: 0, paddingTop: 0 }]}>
          <View style={styles.switchLabelCol}>
            <View style={styles.switchTitleRow}>
              <Vibrate size={16} color={colors.primary} />
              <Text style={[styles.settingLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                Haptic Vibration Feedback
              </Text>
            </View>
            <Text style={[styles.switchSub, { color: colors.textMuted, fontSize: scaleFont(11) }]}>
              Vibrotactile pulses for incoming door knocks, sirens, and button presses
            </Text>
          </View>

          <View style={styles.hapticButtonGroup}>
            {(['light', 'medium', 'heavy'] as const).map((level) => (
              <TouchableOpacity
                key={level}
                style={[
                  styles.hapticBtn,
                  hapticIntensity === level
                    ? { backgroundColor: colors.primary }
                    : { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border },
                ]}
                onPress={() => setHapticIntensity(level)}
                accessibilityLabel={`Set haptic intensity to ${level}`}
                accessibilityRole="button"
              >
                <Text
                  style={[
                    styles.hapticBtnText,
                    {
                      color: hapticIntensity === level ? colors.onPrimary : colors.text,
                      fontWeight: hapticIntensity === level ? '700' : '500',
                    },
                  ]}
                >
                  {level[0].toUpperCase()}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      {/* 7. Cloud Synchronization Status Footer */}
      <View
        style={[
          styles.syncFooter,
          {
            backgroundColor: colors.surfaceContainerLow,
            borderColor: colors.border,
            marginBottom: 24,
          },
        ]}
      >
        <ShieldCheck size={16} color={isAuthenticated ? '#16A34A' : colors.textSecondary} />
        <Text style={[styles.syncFooterText, { color: colors.textSecondary, fontSize: scaleFont(11) }]}>
          {isAuthenticated
            ? 'All profiles & accessibility settings are encrypted and backed up to Supabase.'
            : 'Running in offline guest mode. Sign in to synchronize across your devices.'}
        </Text>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  headerBlock: {
    gap: 4,
  },
  headerTopBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  profileTag: {
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  complianceBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  complianceText: {
    fontWeight: '700',
  },
  screenHeading: {
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  screenSubtitle: {
    lineHeight: 18,
  },
  accountHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  accountLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  avatarBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontWeight: '700',
  },
  accountDetails: {
    flex: 1,
    gap: 2,
  },
  statusBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 16,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusPillText: {
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  accountName: {
    fontWeight: '700',
  },
  editNameBtn: {
    padding: 4,
  },
  editNameInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginVertical: 2,
  },
  nameTextInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  saveNameBtn: {
    padding: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountEmail: {
    marginTop: 1,
  },
  authActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    minHeight: 40,
  },
  authActionText: {
    fontWeight: '700',
  },
  saveSuccessBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    borderRadius: 8,
    marginTop: 6,
  },
  saveSuccessText: {
    fontWeight: '600',
  },
  sectionBlock: {
    gap: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontWeight: '700',
  },
  activeTag: {
    fontWeight: '600',
  },
  profilesStack: {
    gap: 8,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 18,
    minHeight: 64,
  },
  profileLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    paddingRight: 8,
  },
  profileIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileTextBox: {
    flex: 1,
  },
  profileTitle: {
    fontWeight: '700',
  },
  profileDesc: {
    marginTop: 2,
    lineHeight: 15,
  },
  radioIndicator: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  settingIconGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardHeading: {
    fontWeight: '700',
  },
  speedRateTag: {
    fontWeight: '700',
  },
  settingDesc: {
    lineHeight: 18,
  },
  settingItem: {
    gap: 8,
  },
  settingItemLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  settingLabel: {
    fontWeight: '700',
  },
  scalePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  scalePillText: {
    fontWeight: '700',
  },
  scaleButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  scaleBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scaleBtnText: {
    fontSize: 12,
  },
  contrastSwitchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  switchLabelCol: {
    flex: 1,
    paddingRight: 10,
    gap: 2,
  },
  switchTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  switchSub: {
    marginTop: 2,
    lineHeight: 15,
  },
  switchPill: {
    paddingHorizontal: 16,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchPillText: {
    fontWeight: '700',
  },
  speedButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  speedSelectBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedSelectBtnText: {
    fontSize: 13,
  },
  voiceSelectRow: {
    flexDirection: 'row',
    gap: 6,
  },
  voiceBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceBtnText: {
    fontWeight: '600',
  },
  hapticButtonGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  hapticBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hapticBtnText: {
    fontSize: 12,
  },
  syncFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  syncFooterText: {
    flex: 1,
    lineHeight: 16,
  },
});
