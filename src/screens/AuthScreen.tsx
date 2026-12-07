import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import {
  ShieldCheck,
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  Phone,
  Users,
  Building2,
  FileBadge,
} from 'lucide-react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { useUserStore } from '../store/userStore';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppLogo } from '../components/AppLogo';
import { APP_LANGUAGES, normalizeAppLanguage, useT } from '../i18n/translations';
import type { PrimaryAccountType } from '../types/database';

type AuthMode = 'signin' | 'signup' | 'forgot';

const GUARDIAN_RELATIONSHIPS = ['Parent', 'Spouse', 'Sibling', 'Child', 'Caregiver', 'Other'] as const;

const isValidPhone = (v: string) => {
  const digits = v.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
};

interface AuthScreenProps {
  onClose?: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onClose }) => {
  const { colors, scaleFont } = useAppTheme();
  const { signIn, signUp, resetPassword, isAuthLoading, language, setLanguage } = useUserStore();
  const { t } = useT();
  const currentLang = normalizeAppLanguage(language);
  const insets = useSafeAreaInsets();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [accountType, setAccountType] = useState<PrimaryAccountType>('guardian');

  // Guardian fields
  const [guardianName, setGuardianName] = useState('');
  const [relationship, setRelationship] = useState<string>('Parent');

  // NGO fields
  const [ngoName, setNgoName] = useState('');
  const [ngoCoordinator, setNgoCoordinator] = useState('');
  const [ngoRegNumber, setNgoRegNumber] = useState('');

  // Shared primary contact / credentials
  const [primaryPhone, setPrimaryPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleDismiss = () => onClose?.();

  const validate = (): boolean => {
    setErrorMessage(null);
    setSuccessMessage(null);

    const emailTrimmed = email.trim();
    if (!emailTrimmed) {
      setErrorMessage('Please enter the Guardian or NGO email address.');
      return false;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailTrimmed)) {
      setErrorMessage('Please enter a valid email address.');
      return false;
    }

    if (mode === 'forgot') {
      return true;
    }

    if (!password) {
      setErrorMessage('Please enter your password.');
      return false;
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.');
      return false;
    }

    if (mode === 'signup') {
      if (accountType === 'guardian') {
        if (guardianName.trim().length < 2) {
          setErrorMessage("Please enter the Guardian's full name.");
          return false;
        }
      } else {
        if (ngoName.trim().length < 2) {
          setErrorMessage('Please enter the NGO or organization name.');
          return false;
        }
        if (ngoCoordinator.trim().length < 2) {
          setErrorMessage('Please enter the NGO coordinator / caretaker name.');
          return false;
        }
      }

      if (!isValidPhone(primaryPhone)) {
        setErrorMessage('Please enter a valid 7–15 digit phone number for the primary Guardian or NGO.');
        return false;
      }

      if (password !== confirmPassword) {
        setErrorMessage('Passwords do not match. Please verify.');
        return false;
      }
    }

    return true;
  };

  const handleSubmit = async () => {
    if (!validate()) return;

    if (mode === 'signin') {
      const res = await signIn(email, password);
      if (res.success) {
        handleDismiss();
      } else {
        setErrorMessage(res.error || 'Invalid credentials.');
      }
    } else if (mode === 'signup') {
      const res = await signUp(email, password, {
        account_type: accountType,
        account_holder_name: accountType === 'guardian' ? guardianName.trim() : ngoName.trim(),
        contact_name: accountType === 'guardian' ? guardianName.trim() : ngoCoordinator.trim(),
        primary_phone: primaryPhone.trim(),
        guardian_relationship: accountType === 'guardian' ? relationship : 'NGO Coordinator',
        ngo_name: accountType === 'ngo' ? ngoName.trim() : undefined,
        ngo_registration_number: accountType === 'ngo' ? ngoRegNumber.trim() || undefined : undefined,
        language: currentLang,
      });

      if (res.success) {
        if (res.message) {
          setSuccessMessage(res.message);
          setMode('signin');
        } else {
          handleDismiss();
        }
      } else {
        setErrorMessage(res.error || 'Registration failed.');
      }
    } else if (mode === 'forgot') {
      const res = await resetPassword(email);
      if (res.success) {
        setSuccessMessage('Password reset link sent! Please check the Guardian/NGO email.');
      } else {
        setErrorMessage(res.error || 'Failed to send password reset email.');
      }
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingTop: Math.max(insets.top, 16) + 18 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Brand Banner */}
        <View style={styles.brandContainer}>
          <AppLogo size={72} borderRadius={22} style={styles.logoBadge} />
          <Text style={[styles.brandTitle, { color: colors.text, fontSize: scaleFont(22) }]}>
            {t('brandName')}
          </Text>
          <Text style={[styles.brandSubtitle, { color: colors.textSecondary, fontSize: scaleFont(13) }]}>
            {mode === 'signin' && t('authSignInSubtitle')}
            {mode === 'signup' && t('authCreateSubtitle')}
            {mode === 'forgot' && t('authForgotSubtitle')}
          </Text>

          {/* Caregiver-First Info Callout */}
          <View
            style={[
              styles.infoBanner,
              { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border },
            ]}
          >
            <ShieldCheck size={16} color={colors.primary} />
            <Text style={[styles.infoBannerText, { color: colors.textSecondary, fontSize: scaleFont(11.5) }]}>
              Guardian or NGO holds the main login so a blind or disabled person can use the app right away without login barriers.
            </Text>
          </View>

          {/* Language Selector (English / Hindi / Punjabi) */}
          <View style={styles.langRow}>
            {APP_LANGUAGES.map((item) => {
              const active = currentLang === item.code;
              return (
                <TouchableOpacity
                  key={item.code}
                  onPress={() => setLanguage(item.code)}
                  style={[
                    styles.langChip,
                    {
                      backgroundColor: active ? colors.primary : colors.surface,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${item.label} (${item.nativeLabel})`}
                >
                  <Text
                    style={{
                      color: active ? colors.onPrimary : colors.text,
                      fontSize: scaleFont(12),
                      fontWeight: active ? '700' : '600',
                    }}
                  >
                    {item.nativeLabel}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Mode Selector Tabs */}
        <View
          style={[styles.tabSelector, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}
          accessible={true}
          accessibilityRole="tablist"
        >
          {(['signin', 'signup', 'forgot'] as const).map((tab) => {
            const selected = mode === tab;
            const label = tab === 'signin' ? 'Sign In' : tab === 'signup' ? 'Register' : 'Reset';
            return (
              <TouchableOpacity
                key={tab}
                style={[
                  styles.tabBtn,
                  selected && { backgroundColor: colors.surface, shadowColor: '#000', elevation: 2 },
                ]}
                onPress={() => {
                  setMode(tab);
                  setErrorMessage(null);
                  setSuccessMessage(null);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={`${label} tab`}
              >
                <Text
                  style={[
                    styles.tabText,
                    {
                      color: selected ? colors.primary : colors.textSecondary,
                      fontSize: scaleFont(13),
                      fontWeight: selected ? '700' : '500',
                    },
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Error / Success Feedback Banners */}
        {errorMessage && (
          <View style={[styles.feedbackBanner, { backgroundColor: '#FEE2E2', borderColor: '#FCA5A5' }]}>
            <AlertCircle size={18} color="#DC2626" />
            <Text style={[styles.feedbackText, { color: '#B91C1C', fontSize: scaleFont(12) }]}>
              {errorMessage}
            </Text>
          </View>
        )}

        {successMessage && (
          <View style={[styles.feedbackBanner, { backgroundColor: '#DCFCE7', borderColor: '#86EFAC' }]}>
            <CheckCircle2 size={18} color="#15803D" />
            <Text style={[styles.feedbackText, { color: '#166534', fontSize: scaleFont(12) }]}>
              {successMessage}
            </Text>
          </View>
        )}

        {/* Form Inputs */}
        <View style={styles.formContainer}>
          {/* Primary Account Owner Selector (Register mode) */}
          {mode === 'signup' && (
            <>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                  Step 1: Who owns this primary account?
                </Text>
                <View style={styles.roleCardsRow}>
                  <TouchableOpacity
                    style={[
                      styles.roleCard,
                      {
                        backgroundColor: accountType === 'guardian' ? colors.primaryFixed : colors.surface,
                        borderColor: accountType === 'guardian' ? colors.primary : colors.border,
                        borderWidth: accountType === 'guardian' ? 2 : 1,
                      },
                    ]}
                    onPress={() => setAccountType('guardian')}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: accountType === 'guardian' }}
                    accessibilityLabel="Guardian or Caregiver primary account"
                  >
                    <Users size={20} color={accountType === 'guardian' ? colors.primary : colors.textSecondary} />
                    <Text
                      style={[
                        styles.roleCardTitle,
                        { color: colors.text, fontSize: scaleFont(13) },
                      ]}
                    >
                      Guardian
                    </Text>
                    <Text
                      style={[
                        styles.roleCardSub,
                        { color: colors.textMuted, fontSize: scaleFont(11) },
                      ]}
                    >
                      Family / Caregiver
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.roleCard,
                      {
                        backgroundColor: accountType === 'ngo' ? colors.primaryFixed : colors.surface,
                        borderColor: accountType === 'ngo' ? colors.primary : colors.border,
                        borderWidth: accountType === 'ngo' ? 2 : 1,
                      },
                    ]}
                    onPress={() => setAccountType('ngo')}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: accountType === 'ngo' }}
                    accessibilityLabel="NGO or Organization primary account"
                  >
                    <Building2 size={20} color={accountType === 'ngo' ? colors.primary : colors.textSecondary} />
                    <Text
                      style={[
                        styles.roleCardTitle,
                        { color: colors.text, fontSize: scaleFont(13) },
                      ]}
                    >
                      NGO / Center
                    </Text>
                    <Text
                      style={[
                        styles.roleCardSub,
                        { color: colors.textMuted, fontSize: scaleFont(11) },
                      ]}
                    >
                      Care Organization
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {accountType === 'guardian' ? (
                <>
                  <View style={styles.inputGroup}>
                    <Text style={[styles.inputLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                      Guardian Full Name *
                    </Text>
                    <View
                      style={[
                        styles.inputWrapper,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <User size={18} color={colors.textSecondary} style={styles.inputIcon} />
                      <TextInput
                        style={[styles.textInput, { color: colors.text, fontSize: scaleFont(14) }]}
                        placeholder="e.g. Rajesh Sharma"
                        placeholderTextColor={colors.textMuted}
                        value={guardianName}
                        onChangeText={setGuardianName}
                        autoCapitalize="words"
                        accessibilityLabel="Guardian full name"
                      />
                    </View>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={[styles.inputLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                      Relationship to Disabled Person *
                    </Text>
                    <View style={styles.chipsRow}>
                      {GUARDIAN_RELATIONSHIPS.map((rel) => {
                        const active = relationship === rel;
                        return (
                          <TouchableOpacity
                            key={rel}
                            onPress={() => setRelationship(rel)}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: active ? colors.primary : colors.surface,
                                borderColor: active ? colors.primary : colors.border,
                              },
                            ]}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: active }}
                          >
                            <Text
                              style={{
                                color: active ? colors.onPrimary : colors.text,
                                fontSize: scaleFont(12),
                                fontWeight: '600',
                              }}
                            >
                              {rel}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.inputGroup}>
                    <Text style={[styles.inputLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                      NGO / Organization Name *
                    </Text>
                    <View
                      style={[
                        styles.inputWrapper,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Building2 size={18} color={colors.textSecondary} style={styles.inputIcon} />
                      <TextInput
                        style={[styles.textInput, { color: colors.text, fontSize: scaleFont(14) }]}
                        placeholder="e.g. Enable India"
                        placeholderTextColor={colors.textMuted}
                        value={ngoName}
                        onChangeText={setNgoName}
                        autoCapitalize="words"
                        accessibilityLabel="NGO or organization name"
                      />
                    </View>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={[styles.inputLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                      NGO Coordinator / Caretaker Full Name *
                    </Text>
                    <View
                      style={[
                        styles.inputWrapper,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <User size={18} color={colors.textSecondary} style={styles.inputIcon} />
                      <TextInput
                        style={[styles.textInput, { color: colors.text, fontSize: scaleFont(14) }]}
                        placeholder="e.g. Meera Nair"
                        placeholderTextColor={colors.textMuted}
                        value={ngoCoordinator}
                        onChangeText={setNgoCoordinator}
                        autoCapitalize="words"
                        accessibilityLabel="NGO coordinator full name"
                      />
                    </View>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={[styles.inputLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                      NGO Registration No. (Optional)
                    </Text>
                    <View
                      style={[
                        styles.inputWrapper,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <FileBadge size={18} color={colors.textSecondary} style={styles.inputIcon} />
                      <TextInput
                        style={[styles.textInput, { color: colors.text, fontSize: scaleFont(14) }]}
                        placeholder="NGO Darpan / Society Reg. ID"
                        placeholderTextColor={colors.textMuted}
                        value={ngoRegNumber}
                        onChangeText={setNgoRegNumber}
                        autoCapitalize="characters"
                        accessibilityLabel="NGO registration number"
                      />
                    </View>
                  </View>
                </>
              )}

              {/* Primary Phone */}
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                  {accountType === 'guardian' ? 'Guardian Phone Number *' : 'NGO / Coordinator Phone *'}
                </Text>
                <View
                  style={[
                    styles.inputWrapper,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Phone size={18} color={colors.textSecondary} style={styles.inputIcon} />
                  <TextInput
                    style={[styles.textInput, { color: colors.text, fontSize: scaleFont(14) }]}
                    placeholder="+91 98765 43210"
                    placeholderTextColor={colors.textMuted}
                    value={primaryPhone}
                    onChangeText={setPrimaryPhone}
                    keyboardType="phone-pad"
                    accessibilityLabel="Primary phone number"
                  />
                </View>
              </View>
            </>
          )}

          {/* Email Address */}
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
              {mode === 'signup'
                ? accountType === 'guardian'
                  ? 'Guardian Email Address (Login ID) *'
                  : 'Official NGO / Coordinator Email (Login ID) *'
                : 'Guardian or NGO Email Address'}
            </Text>
            <View
              style={[
                styles.inputWrapper,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Mail size={18} color={colors.textSecondary} style={styles.inputIcon} />
              <TextInput
                style={[styles.textInput, { color: colors.text, fontSize: scaleFont(14) }]}
                placeholder={accountType === 'ngo' && mode === 'signup' ? 'care@ngo.org' : 'guardian@example.com'}
                placeholderTextColor={colors.textMuted}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel="Guardian or NGO email address input"
              />
            </View>
          </View>

          {/* Password (Sign In & Sign Up) */}
          {mode !== 'forgot' && (
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                Password
              </Text>
              <View
                style={[
                  styles.inputWrapper,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Lock size={18} color={colors.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={[styles.textInput, { color: colors.text, fontSize: scaleFont(14) }]}
                  placeholder="••••••••"
                  placeholderTextColor={colors.textMuted}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  accessibilityLabel="Password input"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeBtn}
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                  accessibilityRole="button"
                >
                  {showPassword ? (
                    <EyeOff size={18} color={colors.textSecondary} />
                  ) : (
                    <Eye size={18} color={colors.textSecondary} />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Confirm Password (Only in Register) */}
          {mode === 'signup' && (
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.text, fontSize: scaleFont(13) }]}>
                Confirm Password
              </Text>
              <View
                style={[
                  styles.inputWrapper,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Lock size={18} color={colors.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={[styles.textInput, { color: colors.text, fontSize: scaleFont(14) }]}
                  placeholder="••••••••"
                  placeholderTextColor={colors.textMuted}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  accessibilityLabel="Confirm password input"
                />
              </View>
              <Text style={{ color: colors.textMuted, fontSize: scaleFont(11.5), lineHeight: 16, marginTop: 2 }}>
                Next, you will add the disabled person's profile and accessibility needs.
              </Text>
            </View>
          )}

          {/* Submit Action Button */}
          <TouchableOpacity
            style={[
              styles.submitBtn,
              { backgroundColor: colors.primary },
              isAuthLoading && { opacity: 0.7 },
            ]}
            onPress={handleSubmit}
            disabled={isAuthLoading}
            accessibilityLabel={
              mode === 'signin'
                ? 'Sign in with Guardian or NGO account'
                : mode === 'signup'
                ? accountType === 'guardian'
                  ? 'Create Guardian account and continue'
                  : 'Create NGO account and continue'
                : 'Send password reset instructions'
            }
            accessibilityRole="button"
          >
            {isAuthLoading ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <View style={styles.submitBtnRow}>
                <Text
                  style={[
                    styles.submitBtnText,
                    { color: colors.onPrimary, fontSize: scaleFont(15) },
                  ]}
                >
                  {mode === 'signin' && 'Sign In to AccessOne'}
                  {mode === 'signup' &&
                    (accountType === 'guardian'
                      ? 'Create Guardian Account'
                      : 'Create NGO Account')}
                  {mode === 'forgot' && 'Send Reset Instructions'}
                </Text>
                <ArrowRight size={18} color={colors.onPrimary} />
              </View>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingTop: 16,
    paddingBottom: 40,
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: 18,
  },
  logoBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  brandTitle: {
    fontWeight: '700',
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  brandSubtitle: {
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 12,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 12,
  },
  infoBannerText: {
    flex: 1,
    lineHeight: 16,
  },
  langRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  langChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
  },
  tabSelector: {
    flexDirection: 'row',
    borderRadius: 16,
    padding: 4,
    borderWidth: 1,
    marginBottom: 16,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  tabText: {
    letterSpacing: 0.1,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
    marginBottom: 16,
  },
  feedbackText: {
    flex: 1,
    lineHeight: 16,
    fontWeight: '500',
  },
  formContainer: {
    gap: 14,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontWeight: '600',
  },
  roleCardsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  roleCard: {
    flex: 1,
    borderRadius: 16,
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 84,
  },
  roleCardTitle: {
    fontWeight: '700',
    marginTop: 2,
  },
  roleCardSub: {
    textAlign: 'center',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 36,
    justifyContent: 'center',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    minHeight: 50,
  },
  inputIcon: {
    marginRight: 10,
  },
  textInput: {
    flex: 1,
    paddingVertical: 11,
  },
  eyeBtn: {
    padding: 8,
    minWidth: 40,
    alignItems: 'center',
  },
  submitBtn: {
    borderRadius: 18,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  submitBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  submitBtnText: {
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
