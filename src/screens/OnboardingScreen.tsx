/**
 * Mandatory onboarding after Guardian / NGO login:
 *   1. Primary Guardian or NGO (account owner details)
 *   2. Assisted Person (details of the person with a disability)
 *   3. Disability Needs (select disabilities to tailor app tools)
 *   4. Terms & Sign (Guardian / NGO consent & digital signature)
 * Everything is saved atomically via `completeOnboarding`.
 */
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import {
  Accessibility,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  LogOut,
  MapPin,
  ShieldCheck,
  UserRound,
  Users,
} from 'lucide-react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { useUserStore } from '../store/userStore';
import { DISABILITY_OPTIONS, TERMS_VERSION } from '../constants/disabilities';
import { TERMS_SECTIONS } from '../constants/terms';
import { SignaturePad } from '../components/onboarding/SignaturePad';
import { AppLogo } from '../components/AppLogo';
import { APP_LANGUAGES, normalizeAppLanguage, useT } from '../i18n/translations';
import type { DisabilityType, PrimaryAccountType } from '../types/database';
import type { OnboardingPayload } from '../services/supabase/onboarding';

const STEPS = ['Guardian / NGO', 'Assisted Person', 'Disability Needs', 'Terms & Sign'] as const;
const RELATIONSHIPS = ['Parent', 'Spouse', 'Sibling', 'Child', 'Caregiver', 'Other'];
const ID_PROOFS = ['Aadhaar', 'UDID Caregiver', 'Voter ID', 'Other'];

type NgoLocation = { latitude: number; longitude: number; accuracy: number; capturedAt: string; address: string };

const isPhone = (v: string) => v.replace(/\D/g, '').length >= 7 && v.replace(/\D/g, '').length <= 15;
const isEmail = (v: string) => !v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

export const OnboardingScreen: React.FC = () => {
  const { colors, scaleFont } = useAppTheme();
  const insets = useSafeAreaInsets();
  const user = useUserStore((s) => s.user);
  const accountEmail = useUserStore((s) => s.email);
  const language = useUserStore((s) => s.language);
  const setLanguage = useUserStore((s) => s.setLanguage);
  const activeLang = normalizeAppLanguage(language);
  const { t } = useT();
  const completeOnboarding = useUserStore((s) => s.completeOnboarding);
  const signOut = useUserStore((s) => s.signOut);
  const scrollRef = useRef<any>(null);

  const meta = (user?.user_metadata || {}) as Record<string, any>;
  const initialType: PrimaryAccountType = meta.account_type === 'ngo' ? 'ngo' : 'guardian';

  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [scrollLocked, setScrollLocked] = useState(false);

  // Step 1: Primary Guardian or NGO
  const [accountType, setAccountType] = useState<PrimaryAccountType>(initialType);

  // Guardian details (primary when accountType === 'guardian', optional secondary contact when 'ngo')
  const [gName, setGName] = useState(
    initialType === 'guardian' ? meta.full_name || meta.account_holder_name || '' : ''
  );
  const [gRelation, setGRelation] = useState(meta.guardian_relationship || 'Parent');
  const [gPhone, setGPhone] = useState(initialType === 'guardian' ? meta.primary_phone || '' : '');
  const [gEmail, setGEmail] = useState(initialType === 'guardian' ? accountEmail || '' : '');
  const [gAddress, setGAddress] = useState('');
  const [gIdType, setGIdType] = useState('');
  const [gIdNumber, setGIdNumber] = useState('');

  // NGO details (primary when accountType === 'ngo', optional affiliation when 'guardian')
  const [guardianHasNgo, setGuardianHasNgo] = useState<boolean>(false);
  const [ngoMember, setNgoMember] = useState<'self' | 'guardian' | 'both'>('guardian');
  const [ngoName, setNgoName] = useState(meta.ngo_name || '');
  const [ngoReg, setNgoReg] = useState(meta.ngo_registration_number || '');
  const [ngoContact, setNgoContact] = useState(
    meta.ngo_contact_person || (initialType === 'ngo' ? meta.full_name || '' : '')
  );
  const [ngoPhone, setNgoPhone] = useState(initialType === 'ngo' ? meta.primary_phone || '' : '');
  const [ngoEmail, setNgoEmail] = useState(initialType === 'ngo' ? accountEmail || '' : '');
  const [ngoAddress, setNgoAddress] = useState('');
  const [ngoLocation, setNgoLocation] = useState<NgoLocation | null>(null);
  const [locating, setLocating] = useState(false);

  // Step 2: Assisted Person (Disabled Person Details)
  const [assistedName, setAssistedName] = useState(meta.assisted_person_name || '');
  const [assistedPhone, setAssistedPhone] = useState('');
  const [assistedDob, setAssistedDob] = useState('');
  const [assistedUdid, setAssistedUdid] = useState('');

  // Step 3: Disability & Accessibility Needs
  const [disabilities, setDisabilities] = useState<DisabilityType[]>([]);
  const [notes, setNotes] = useState('');

  // Step 4: Consent & Signature
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreeData, setAgreeData] = useState(false);
  const [signerRole, setSignerRole] = useState<'self' | 'guardian' | 'ngo'>(
    initialType === 'ngo' ? 'ngo' : 'guardian'
  );
  const [signerName, setSignerName] = useState(
    initialType === 'ngo'
      ? meta.ngo_contact_person || meta.full_name || ''
      : meta.full_name || meta.account_holder_name || ''
  );
  const [signerEdited, setSignerEdited] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);

  const ngoActive = accountType === 'ngo' || guardianHasNgo;

  const input = (extra?: object) => [
    styles.input,
    { borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, fontSize: scaleFont(16) },
    extra,
  ];

  const handleAccountTypeSwitch = (nextType: PrimaryAccountType) => {
    setAccountType(nextType);
    setError(null);
    if (!signerEdited) {
      if (nextType === 'ngo') {
        setSignerRole('ngo');
        setSignerName(ngoContact.trim() || ngoName.trim());
      } else {
        setSignerRole('guardian');
        setSignerName(gName.trim());
      }
    }
  };

  const captureNgoLocation = async () => {
    setLocating(true);
    setError(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setError('Location permission is needed to verify the NGO office.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
      let address = '';
      try {
        const [place] = await Location.reverseGeocodeAsync({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
        if (place) {
          address = [place.name, place.street, place.district, place.city, place.region, place.postalCode]
            .filter(Boolean)
            .join(', ');
        }
      } catch {}
      setNgoLocation({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: Math.round(pos.coords.accuracy || 0),
        capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
        address,
      });
      if (!ngoAddress.trim() && address) setNgoAddress(address);
    } catch (e: any) {
      setError(`Could not get location: ${e?.message || e}`);
    } finally {
      setLocating(false);
    }
  };

  const validate = (): string | null => {
    if (step === 0) {
      if (accountType === 'guardian') {
        if (gName.trim().length < 2) return "Enter the Guardian's full name.";
        if (!isPhone(gPhone)) return "Enter the Guardian's phone number (7–15 digits).";
        if (!isEmail(gEmail)) return 'Enter a valid Guardian email or leave it empty.';
        if (guardianHasNgo) {
          if (ngoName.trim().length < 2) return 'Enter the NGO name.';
          if (ngoPhone.trim() && !isPhone(ngoPhone)) return 'Enter a valid NGO phone number.';
          if (!isEmail(ngoEmail)) return 'Enter a valid NGO email or leave it empty.';
          if (!ngoLocation) return 'Capture the live location at the NGO office for verification.';
        }
      } else {
        if (ngoName.trim().length < 2) return 'Enter the NGO / organization name.';
        if (ngoContact.trim().length < 2) return 'Enter the primary coordinator / caretaker name.';
        if (!isPhone(ngoPhone)) return 'Enter the NGO / coordinator phone number (7–15 digits).';
        if (!isEmail(ngoEmail)) return 'Enter a valid NGO email or leave it empty.';
        if (!ngoLocation) return 'Capture the live GPS location at the NGO office for verification.';
        if (gPhone.trim() && !isPhone(gPhone)) return 'Enter a valid family guardian phone number or leave it empty.';
      }
    }
    if (step === 1) {
      if (assistedName.trim().length < 2) return "Enter the assisted person's full name.";
      if (assistedPhone.trim() && !isPhone(assistedPhone)) {
        return 'Enter a valid mobile number (7–15 digits) or leave it empty.';
      }
      if (assistedDob.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(assistedDob.trim())) {
        return 'Enter date of birth as YYYY-MM-DD.';
      }
    }
    if (step === 2 && !disabilities.length) {
      return 'Select at least one disability so we can configure the right assistive tools.';
    }
    if (step === 3) {
      if (!agreeTerms || !agreeData) return 'Please accept both consent statements.';
      if (signerName.trim().length < 2) return 'Enter the full name of the person signing.';
      if (!signature) return 'Please sign in the signature box.';
    }
    return null;
  };

  const next = async () => {
    const problem = validate();
    setError(problem);
    if (problem) return;

    if (step < STEPS.length - 1) {
      if (step === 0 && !signerEdited) {
        if (accountType === 'ngo') {
          setSignerRole('ngo');
          setSignerName(ngoContact.trim() || ngoName.trim());
        } else {
          setSignerRole('guardian');
          setSignerName(gName.trim());
        }
      }
      setStep(step + 1);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    const holderName = accountType === 'ngo' ? ngoName.trim() : gName.trim();
    const resolvedGuardian =
      accountType === 'guardian' || (gName.trim().length >= 2 && isPhone(gPhone))
        ? {
            full_name: gName.trim(),
            relationship: gRelation,
            phone: gPhone.trim(),
            email: gEmail.trim() || undefined,
            address: gAddress.trim() || undefined,
            id_proof_type: gIdType || undefined,
            id_proof_number: gIdNumber.trim() || undefined,
          }
        : {
            full_name: ngoContact.trim() || ngoName.trim(),
            relationship: 'NGO Coordinator',
            phone: ngoPhone.trim(),
            email: ngoEmail.trim() || accountEmail || undefined,
            address: ngoAddress.trim() || undefined,
          };

    const payload: OnboardingPayload = {
      account_type: accountType,
      account_holder_name: holderName,
      assisted_person_name: assistedName.trim(),
      assisted_person_udid: assistedUdid.trim() || undefined,
      disabilities,
      disability_notes: notes.trim() || undefined,
      phone: assistedPhone.trim() || undefined,
      date_of_birth: assistedDob.trim() || undefined,
      language: activeLang,
      guardian: resolvedGuardian,
      ngo: ngoActive
        ? {
            affiliated_member: accountType === 'ngo' ? 'both' : ngoMember,
            ngo_name: ngoName.trim(),
            registration_number: ngoReg.trim() || undefined,
            contact_person: ngoContact.trim() || undefined,
            phone: ngoPhone.trim() || undefined,
            email: ngoEmail.trim() || undefined,
            office_address: ngoAddress.trim() || undefined,
            office_latitude: ngoLocation?.latitude,
            office_longitude: ngoLocation?.longitude,
            location_accuracy_m: ngoLocation?.accuracy,
            location_captured_at: ngoLocation?.capturedAt,
          }
        : null,
      consent: {
        terms_version: TERMS_VERSION,
        signer_name: signerName.trim(),
        signer_role: signerRole,
        signature_svg: signature!,
        device_info: {
          platform: Platform.OS,
          version: String(Platform.Version),
          signed_at_local: new Date().toString(),
          account_type: accountType,
          account_holder_name: holderName,
          assisted_person_name: assistedName.trim(),
        },
      },
    };

    setSaving(true);
    const res = await completeOnboarding(payload);
    setSaving(false);
    if (!res.success) setError(res.error || 'Could not save. Please try again.');
  };

  const back = () => {
    setError(null);
    if (step > 0) setStep(step - 1);
  };

  const Chip: React.FC<{ label: string; selected: boolean; onPress: () => void }> = ({ label, selected, onPress }) => (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? colors.primary : colors.surface,
          borderColor: selected ? colors.primary : colors.border,
        },
      ]}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
    >
      <Text style={{ color: selected ? colors.onPrimary : colors.text, fontWeight: '600', fontSize: scaleFont(13) }}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  const Label: React.FC<{ text: string; required?: boolean }> = ({ text, required }) => (
    <Text style={[styles.label, { color: colors.text, fontSize: scaleFont(14) }]}>
      {text}
      {required ? <Text style={{ color: colors.sos }}> *</Text> : null}
    </Text>
  );

  const Check2: React.FC<{ checked: boolean; onPress: () => void; text: string }> = ({ checked, onPress, text }) => (
    <Pressable onPress={onPress} style={styles.checkRow} accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <View
        style={[
          styles.checkbox,
          { borderColor: checked ? colors.primary : colors.textMuted, backgroundColor: checked ? colors.primary : 'transparent' },
        ]}
      >
        {checked && <Check size={16} color={colors.onPrimary} />}
      </View>
      <Text style={{ flex: 1, color: colors.text, fontSize: scaleFont(14), lineHeight: 20 }}>{text}</Text>
    </Pressable>
  );

  const StepIcon = [accountType === 'ngo' ? Building2 : Users, UserRound, Accessibility, ShieldCheck][step];

  const renderNgoLocationCard = (requiredLabel: string) => (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.rowCenter}>
        <MapPin size={18} color={colors.text} />
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: scaleFont(15) }}>{requiredLabel}</Text>
      </View>
      <Text style={{ color: colors.textMuted, fontSize: scaleFont(13), lineHeight: 19 }}>
        Be at the NGO office and tap the button below. Current GPS coordinates are recorded once to verify the organization.
      </Text>
      {ngoLocation && (
        <View style={[styles.locBox, { backgroundColor: colors.successContainer }]}>
          <CheckCircle2 size={16} color={colors.success} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: scaleFont(13) }}>
              {ngoLocation.latitude.toFixed(6)}, {ngoLocation.longitude.toFixed(6)} (±{ngoLocation.accuracy} m)
            </Text>
            {!!ngoLocation.address && (
              <Text style={{ color: colors.textSecondary, fontSize: scaleFont(12) }}>{ngoLocation.address}</Text>
            )}
            <Text style={{ color: colors.textMuted, fontSize: scaleFont(11) }}>
              Captured {new Date(ngoLocation.capturedAt).toLocaleString()}
            </Text>
            <Text
              style={{ color: colors.accent, fontSize: scaleFont(12), fontWeight: '700', marginTop: 4 }}
              onPress={() => Linking.openURL(`https://maps.google.com/?q=${ngoLocation.latitude},${ngoLocation.longitude}`)}
              accessibilityRole="link"
            >
              View on map
            </Text>
          </View>
        </View>
      )}
      <TouchableOpacity
        style={[styles.secondaryBtn, { borderColor: colors.primary }]}
        onPress={captureNgoLocation}
        disabled={locating}
        accessibilityRole="button"
        accessibilityLabel="Capture live location of the NGO office"
      >
        {locating ? <ActivityIndicator color={colors.primary} /> : <MapPin size={18} color={colors.primary} />}
        <Text style={{ color: colors.primary, fontWeight: '700', fontSize: scaleFont(14) }}>
          {ngoLocation ? 'Capture again' : 'Capture office location'}
        </Text>
      </TouchableOpacity>
      <Label text="Office address" />
      <TextInput
        style={input({ minHeight: 70, textAlignVertical: 'top' })}
        multiline
        value={ngoAddress}
        onChangeText={setNgoAddress}
        placeholder="Filled from GPS; edit if needed"
        placeholderTextColor={colors.textMuted}
      />
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
        <View style={styles.headerRow}>
          <AppLogo size={42} borderRadius={12} style={styles.iconBox} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.textMuted, fontSize: scaleFont(12), fontWeight: '600' }}>
              Step {step + 1} of {STEPS.length}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <StepIcon size={18} color={colors.primary} />
              <Text style={{ color: colors.text, fontSize: scaleFont(20), fontWeight: '700' }}>{STEPS[step]}</Text>
            </View>
          </View>
          <TouchableOpacity onPress={signOut} style={styles.signOut} accessibilityRole="button" accessibilityLabel="Sign out">
            <LogOut size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
        <View style={styles.progress}>
          {STEPS.map((s, i) => (
            <View
              key={s}
              style={[styles.progressSeg, { backgroundColor: i <= step ? colors.primary : colors.surfaceContainerHigh }]}
            />
          ))}
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!scrollLocked}
      >
        {/* STEP 1: PRIMARY GUARDIAN OR NGO */}
        {step === 0 && (
          <View style={styles.gap}>
            <Text style={[styles.lead, { color: colors.textSecondary, fontSize: scaleFont(15) }]}>
              First, confirm the primary Guardian or NGO managing this AccessOne account. Next, we will add the disabled person's profile.
            </Text>

            <Label text="Primary account belongs to" required />
            <View style={styles.roleCardsRow}>
              <TouchableOpacity
                onPress={() => handleAccountTypeSwitch('guardian')}
                style={[
                  styles.roleCard,
                  {
                    backgroundColor: accountType === 'guardian' ? colors.primaryFixed : colors.surface,
                    borderColor: accountType === 'guardian' ? colors.primary : colors.border,
                    borderWidth: accountType === 'guardian' ? 2 : 1,
                  },
                ]}
                accessibilityRole="radio"
                accessibilityState={{ selected: accountType === 'guardian' }}
              >
                <Users size={20} color={accountType === 'guardian' ? colors.primary : colors.textSecondary} />
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: scaleFont(14) }}>Guardian</Text>
                <Text style={{ color: colors.textMuted, fontSize: scaleFont(11) }}>Parent / Family / Caregiver</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => handleAccountTypeSwitch('ngo')}
                style={[
                  styles.roleCard,
                  {
                    backgroundColor: accountType === 'ngo' ? colors.primaryFixed : colors.surface,
                    borderColor: accountType === 'ngo' ? colors.primary : colors.border,
                    borderWidth: accountType === 'ngo' ? 2 : 1,
                  },
                ]}
                accessibilityRole="radio"
                accessibilityState={{ selected: accountType === 'ngo' }}
              >
                <Building2 size={20} color={accountType === 'ngo' ? colors.primary : colors.textSecondary} />
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: scaleFont(14) }}>NGO</Text>
                <Text style={{ color: colors.textMuted, fontSize: scaleFont(11) }}>Organization / Care Home</Text>
              </TouchableOpacity>
            </View>

            {accountType === 'guardian' ? (
              <>
                <Label text="Guardian full name" required />
                <TextInput
                  style={input()}
                  value={gName}
                  onChangeText={setGName}
                  placeholder="Full name"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="Guardian full name"
                />
                <Label text="Relationship to assisted person" required />
                <View style={styles.chips}>
                  {RELATIONSHIPS.map((r) => (
                    <Chip key={r} label={r} selected={gRelation === r} onPress={() => setGRelation(r)} />
                  ))}
                </View>
                <Label text="Guardian phone" required />
                <TextInput
                  style={input()}
                  value={gPhone}
                  onChangeText={setGPhone}
                  keyboardType="phone-pad"
                  placeholder="+91 98765 43210"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="Guardian phone"
                />
                <Label text="Guardian email" />
                <TextInput
                  style={input()}
                  value={gEmail}
                  onChangeText={setGEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholder="name@example.com"
                  placeholderTextColor={colors.textMuted}
                />
                <Label text="Guardian residential address" />
                <TextInput
                  style={input({ minHeight: 70, textAlignVertical: 'top' })}
                  multiline
                  value={gAddress}
                  onChangeText={setGAddress}
                  placeholder="House, street, city, PIN"
                  placeholderTextColor={colors.textMuted}
                />
                <Label text="Guardian ID proof (optional)" />
                <View style={styles.chips}>
                  {ID_PROOFS.map((r) => (
                    <Chip key={r} label={r} selected={gIdType === r} onPress={() => setGIdType(gIdType === r ? '' : r)} />
                  ))}
                </View>
                {!!gIdType && (
                  <TextInput
                    style={input()}
                    value={gIdNumber}
                    onChangeText={setGIdNumber}
                    autoCapitalize="characters"
                    placeholder={`${gIdType} number`}
                    placeholderTextColor={colors.textMuted}
                  />
                )}

                <Label text="Also connected to an NGO? (optional)" />
                <View style={styles.chips}>
                  <Chip label="No" selected={!guardianHasNgo} onPress={() => setGuardianHasNgo(false)} />
                  <Chip label="Yes, add NGO" selected={guardianHasNgo} onPress={() => setGuardianHasNgo(true)} />
                </View>

                {guardianHasNgo && (
                  <>
                    <Label text="Who is the NGO member?" required />
                    <View style={styles.chips}>
                      <Chip label="Assisted person" selected={ngoMember === 'self'} onPress={() => setNgoMember('self')} />
                      <Chip label="Guardian" selected={ngoMember === 'guardian'} onPress={() => setNgoMember('guardian')} />
                      <Chip label="Both" selected={ngoMember === 'both'} onPress={() => setNgoMember('both')} />
                    </View>
                    <Label text="NGO name" required />
                    <TextInput
                      style={input()}
                      value={ngoName}
                      onChangeText={setNgoName}
                      placeholder="e.g. Enable India"
                      placeholderTextColor={colors.textMuted}
                    />
                    <Label text="NGO registration number" />
                    <TextInput
                      style={input()}
                      value={ngoReg}
                      onChangeText={setNgoReg}
                      autoCapitalize="characters"
                      placeholder="NGO Darpan / society reg. no."
                      placeholderTextColor={colors.textMuted}
                    />
                    <Label text="NGO phone" />
                    <TextInput
                      style={input()}
                      value={ngoPhone}
                      onChangeText={setNgoPhone}
                      keyboardType="phone-pad"
                      placeholder="+91 …"
                      placeholderTextColor={colors.textMuted}
                    />
                    {renderNgoLocationCard('NGO office live location *')}
                  </>
                )}
              </>
            ) : (
              <>
                <Label text="NGO / Organization name" required />
                <TextInput
                  style={input()}
                  value={ngoName}
                  onChangeText={setNgoName}
                  placeholder="e.g. Enable India"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="NGO name"
                />
                <Label text="Primary coordinator / caretaker name" required />
                <TextInput
                  style={input()}
                  value={ngoContact}
                  onChangeText={setNgoContact}
                  placeholder="Full name of authorized staff"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="NGO coordinator name"
                />
                <Label text="NGO / Coordinator phone" required />
                <TextInput
                  style={input()}
                  value={ngoPhone}
                  onChangeText={setNgoPhone}
                  keyboardType="phone-pad"
                  placeholder="+91 98765 43210"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="NGO phone"
                />
                <Label text="NGO registration number" />
                <TextInput
                  style={input()}
                  value={ngoReg}
                  onChangeText={setNgoReg}
                  autoCapitalize="characters"
                  placeholder="NGO Darpan / society reg. no."
                  placeholderTextColor={colors.textMuted}
                />
                <Label text="Official NGO email" />
                <TextInput
                  style={input()}
                  value={ngoEmail}
                  onChangeText={setNgoEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholder="office@ngo.org"
                  placeholderTextColor={colors.textMuted}
                />

                {renderNgoLocationCard('NGO office live location *')}

                <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: scaleFont(15) }}>
                    Family Guardian Contact (optional)
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: scaleFont(12.5), lineHeight: 18 }}>
                    If the assisted person also has a family guardian to contact in emergencies, add them here. Otherwise the NGO coordinator is set as primary contact.
                  </Text>
                  <Label text="Family guardian name" />
                  <TextInput
                    style={input()}
                    value={gName}
                    onChangeText={setGName}
                    placeholder="Optional"
                    placeholderTextColor={colors.textMuted}
                  />
                  <Label text="Family guardian phone" />
                  <TextInput
                    style={input()}
                    value={gPhone}
                    onChangeText={setGPhone}
                    keyboardType="phone-pad"
                    placeholder="Optional"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              </>
            )}
          </View>
        )}

        {/* STEP 2: ASSISTED PERSON DETAILS */}
        {step === 1 && (
          <View style={styles.gap}>
            <Text style={[styles.lead, { color: colors.textSecondary, fontSize: scaleFont(15) }]}>
              Account owner set ({accountType === 'ngo' ? ngoName.trim() : gName.trim()}). Now enter the details of the person with a disability who will use AccessOne AI.
            </Text>

            <Label text="Disabled / Assisted person full name" required />
            <TextInput
              style={input()}
              value={assistedName}
              onChangeText={setAssistedName}
              placeholder="e.g. Kamla Devi"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="words"
              accessibilityLabel="Assisted person full name"
            />

            <Label text={t('settingsLanguageTitle')} />
            <View style={styles.chips}>
              {APP_LANGUAGES.map((item) => (
                <Chip
                  key={item.code}
                  label={item.nativeLabel}
                  selected={activeLang === item.code}
                  onPress={() => setLanguage(item.code)}
                />
              ))}
            </View>

            <Label text="Assisted person mobile number (optional)" />
            <TextInput
              style={input()}
              value={assistedPhone}
              onChangeText={setAssistedPhone}
              keyboardType="phone-pad"
              placeholder="+91 98765 43210"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Assisted person mobile number"
            />

            <Label text="Date of birth (YYYY-MM-DD, optional)" />
            <TextInput
              style={input()}
              value={assistedDob}
              onChangeText={setAssistedDob}
              placeholder="1985-08-15"
              placeholderTextColor={colors.textMuted}
              keyboardType="numbers-and-punctuation"
              accessibilityLabel="Assisted person date of birth"
            />

            <Label text="UDID / Disability card number (optional)" />
            <TextInput
              style={input()}
              value={assistedUdid}
              onChangeText={setAssistedUdid}
              autoCapitalize="characters"
              placeholder="e.g. MH1234567890"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="UDID or disability card number"
            />
          </View>
        )}

        {/* STEP 3: DISABILITY & ASSISTIVE NEEDS */}
        {step === 2 && (
          <View style={styles.gap}>
            <Text style={[styles.lead, { color: colors.textSecondary, fontSize: scaleFont(15) }]}>
              Select every disability that applies to {assistedName.trim() || 'the assisted person'}. AccessOne will show only the features they need.
            </Text>
            {DISABILITY_OPTIONS.map((d) => {
              const selected = disabilities.includes(d.id);
              return (
                <Pressable
                  key={d.id}
                  onPress={() => setDisabilities((cur) => (selected ? cur.filter((x) => x !== d.id) : [...cur, d.id]))}
                  style={[
                    styles.option,
                    {
                      backgroundColor: colors.surface,
                      borderColor: selected ? colors.primary : colors.border,
                      borderWidth: selected ? 2 : 1,
                    },
                  ]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${d.label}. ${d.description}`}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: scaleFont(16) }}>{d.label}</Text>
                    <Text style={{ color: colors.textMuted, fontSize: scaleFont(13), marginTop: 2 }}>{d.description}</Text>
                  </View>
                  <View
                    style={[
                      styles.checkbox,
                      {
                        borderColor: selected ? colors.primary : colors.textMuted,
                        backgroundColor: selected ? colors.primary : 'transparent',
                      },
                    ]}
                  >
                    {selected && <Check size={16} color={colors.onPrimary} />}
                  </View>
                </Pressable>
              );
            })}
            <Label text="Accessibility notes (optional)" />
            <TextInput
              style={input({ minHeight: 80, textAlignVertical: 'top' })}
              multiline
              value={notes}
              onChangeText={setNotes}
              placeholder="e.g. Completely blind, prefers Hindi voice guidance"
              placeholderTextColor={colors.textMuted}
            />
          </View>
        )}

        {/* STEP 4: TERMS & GUARDIAN/NGO CONSENT SIGNATURE */}
        {step === 3 && (
          <View style={styles.gap}>
            <View style={[styles.terms, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <ScrollView nestedScrollEnabled style={{ maxHeight: 300 }} accessibilityLabel="Terms and conditions">
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: scaleFont(16), marginBottom: 8 }}>
                  Terms & Conditions (Guardian / NGO Primary Account)
                </Text>
                {TERMS_SECTIONS.map((sec) => (
                  <View key={sec.title} style={{ marginBottom: 12 }}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: scaleFont(14) }}>{sec.title}</Text>
                    <Text style={{ color: colors.textSecondary, fontSize: scaleFont(13), lineHeight: 20, marginTop: 2 }}>
                      {sec.body}
                    </Text>
                  </View>
                ))}
                <Text style={{ color: colors.textMuted, fontSize: scaleFont(11) }}>Version {TERMS_VERSION}</Text>
              </ScrollView>
            </View>

            <Check2
              checked={agreeTerms}
              onPress={() => setAgreeTerms(!agreeTerms)}
              text="I have read these Terms & Conditions, explained them to the assisted person where possible, and agree as primary account holder."
            />
            <Check2
              checked={agreeData}
              onPress={() => setAgreeData(!agreeData)}
              text={`I consent to AccessOne storing my ${accountType === 'ngo' ? 'NGO' : 'Guardian'} account details and ${assistedName.trim() || 'the assisted person'}'s disability profile to personalize assistive tools and ensure safety.`}
            />

            <Label text="Who is signing?" required />
            <View style={styles.chips}>
              {accountType === 'ngo' ? (
                <>
                  <Chip
                    label="NGO Representative"
                    selected={signerRole === 'ngo'}
                    onPress={() => {
                      setSignerRole('ngo');
                      setSignerName(ngoContact.trim() || ngoName.trim());
                      setSignerEdited(false);
                    }}
                  />
                  <Chip
                    label="Family Guardian"
                    selected={signerRole === 'guardian'}
                    onPress={() => {
                      setSignerRole('guardian');
                      setSignerName(gName.trim() || ngoContact.trim());
                      setSignerEdited(false);
                    }}
                  />
                </>
              ) : (
                <>
                  <Chip
                    label="Guardian / Caregiver"
                    selected={signerRole === 'guardian'}
                    onPress={() => {
                      setSignerRole('guardian');
                      setSignerName(gName.trim());
                      setSignerEdited(false);
                    }}
                  />
                  <Chip
                    label="Assisted Person (with Guardian)"
                    selected={signerRole === 'self'}
                    onPress={() => {
                      setSignerRole('self');
                      setSignerName(assistedName.trim());
                      setSignerEdited(false);
                    }}
                  />
                </>
              )}
            </View>

            <Label text="Full name of signer" required />
            <TextInput
              style={input()}
              value={signerName}
              onChangeText={(val) => {
                setSignerName(val);
                setSignerEdited(true);
              }}
              placeholder="Full name"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Full name of signer"
            />
            <Label text="Digital signature" required />
            <SignaturePad onChange={setSignature} onDrawingChange={setScrollLocked} />
            <Text style={{ color: colors.textMuted, fontSize: scaleFont(12) }}>
              Signed on {new Date().toLocaleDateString()} · stored securely as consent record
            </Text>
          </View>
        )}

        {error && (
          <Text style={[styles.error, { color: colors.sos, fontSize: scaleFont(14) }]} accessibilityLiveRegion="assertive">
            {error}
          </Text>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12), backgroundColor: colors.background }]}>
        {step > 0 && (
          <TouchableOpacity
            style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={back}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <ArrowLeft size={20} color={colors.text} />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.nextBtn, { backgroundColor: colors.primary, opacity: saving ? 0.7 : 1 }]}
          onPress={next}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel={step === STEPS.length - 1 ? 'Agree, sign and finish' : 'Continue'}
        >
          {saving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <>
              <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: scaleFont(16) }}>
                {step === STEPS.length - 1 ? 'Agree, sign & finish' : 'Continue'}
              </Text>
              <ArrowRight size={18} color={colors.onPrimary} />
            </>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingBottom: 12, gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 44, height: 44, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  signOut: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  progress: { flexDirection: 'row', gap: 6 },
  progressSeg: { flex: 1, height: 5, borderRadius: 3 },
  body: { padding: 16, paddingBottom: 32 },
  gap: { gap: 12 },
  lead: { lineHeight: 22 },
  label: { fontWeight: '600', marginTop: 4 },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, minHeight: 50 },
  roleCardsRow: { flexDirection: 'row', gap: 10 },
  roleCard: {
    flex: 1,
    borderRadius: 16,
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 88,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, minHeight: 40, justifyContent: 'center' },
  option: { borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72 },
  checkbox: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 6, minHeight: 44 },
  card: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 10, marginTop: 6 },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  locBox: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 14, alignItems: 'flex-start' },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderRadius: 24, minHeight: 48 },
  terms: { borderWidth: 1, borderRadius: 20, padding: 14 },
  error: { marginTop: 16, fontWeight: '600' },
  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 10 },
  backBtn: { width: 56, height: 56, borderRadius: 28, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  nextBtn: { flex: 1, height: 56, borderRadius: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
});
