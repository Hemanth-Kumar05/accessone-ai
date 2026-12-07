/**
 * Settings card: shows the Assisted Person (disabled user) profile and
 * disabilities that decide which features are shown, plus the primary
 * Guardian and NGO details captured during onboarding.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Accessibility, Building2, Check, Edit2, Save, UserRound, Users } from 'lucide-react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useUserStore } from '../../store/userStore';
import { DISABILITY_OPTIONS } from '../../constants/disabilities';
import { onboardingService, Guardian, NgoAffiliation } from '../../services/supabase/onboarding';
import type { DisabilityType } from '../../types/database';

const STATUS_STYLE = {
  pending: { bg: '#FEF3C7', fg: '#B45309', label: 'Verification pending' },
  verified: { bg: '#E6F6EC', fg: '#15803D', label: 'Verified' },
  rejected: { bg: '#FDECEC', fg: '#B91C1C', label: 'Not verified' },
} as const;

export const DisabilityProfileCard: React.FC = () => {
  const { colors, scaleFont } = useAppTheme();
  const user = useUserStore((s) => s.user);
  const profile = useUserStore((s) => s.profile);
  const accountType = useUserStore((s) => s.accountType);
  const assistedPersonName = useUserStore((s) => s.assistedPersonName);
  const displayName = useUserStore((s) => s.displayName);
  const saved = useUserStore((s) => s.profile?.disabilities) || [];
  const setDisabilities = useUserStore((s) => s.setDisabilities);
  const updateUserProfile = useUserStore((s) => s.updateUserProfile);

  const [selected, setSelected] = useState<DisabilityType[]>(saved);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [guardian, setGuardian] = useState<Guardian | null>(null);
  const [ngo, setNgo] = useState<NgoAffiliation | null>(null);

  const currentAssistedName = assistedPersonName || displayName;
  const [editingAssisted, setEditingAssisted] = useState(false);
  const [assistedInput, setAssistedInput] = useState(currentAssistedName);
  const [savingAssisted, setSavingAssisted] = useState(false);

  const udidNumber =
    profile?.assisted_person_udid || (user?.user_metadata?.assisted_person_udid as string | undefined) || '';

  useEffect(() => {
    setSelected(saved);
  }, [saved.join()]);

  useEffect(() => {
    if (!user?.id) return;
    onboardingService.getGuardian(user.id).then(setGuardian);
    onboardingService.getNgo(user.id).then(setNgo);
  }, [user?.id]);

  const dirty = selected.slice().sort().join() !== saved.slice().sort().join();

  const save = async () => {
    setSaving(true);
    const res = await setDisabilities(selected);
    setSaving(false);
    setMessage(
      res.success
        ? { ok: true, text: 'Saved. Your tabs and home screen now match this profile.' }
        : { ok: false, text: res.error || 'Could not save.' }
    );
  };

  const saveAssistedName = async () => {
    if (assistedInput.trim().length < 2) return;
    setSavingAssisted(true);
    const res = await updateUserProfile({
      assisted_person_name: assistedInput.trim(),
      display_name: assistedInput.trim(),
    });
    setSavingAssisted(false);
    if (res.success) {
      setEditingAssisted(false);
      setMessage({ ok: true, text: 'Assisted person name updated.' });
    } else {
      setMessage({ ok: false, text: res.error || 'Could not update name.' });
    }
  };

  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];
  return (
    <View style={styles.wrap}>
      {/* Assisted Person (Disabled User) Details + Disability Profile */}
      <View style={card}>
        <View style={styles.row}>
          <UserRound size={18} color={colors.primary} />
          <Text style={[styles.title, { color: colors.text, fontSize: scaleFont(16), flex: 1 }]}>
            Assisted Person (App User)
          </Text>
          {!editingAssisted && (
            <TouchableOpacity
              onPress={() => {
                setAssistedInput(currentAssistedName);
                setEditingAssisted(true);
              }}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel="Edit assisted person name"
            >
              <Edit2 size={14} color={colors.primary} />
            </TouchableOpacity>
          )}
        </View>

        {!editingAssisted ? (
          <Text style={{ color: colors.text, fontSize: scaleFont(16), fontWeight: '700' }}>
            {currentAssistedName}
          </Text>
        ) : (
          <View style={styles.editRow}>
            <TextInput
              style={[styles.editInput, { borderColor: colors.primary, color: colors.text, fontSize: scaleFont(14) }]}
              value={assistedInput}
              onChangeText={setAssistedInput}
              autoFocus
              accessibilityLabel="Assisted person name input"
            />
            <TouchableOpacity
              style={[styles.saveSmallBtn, { backgroundColor: colors.primary }]}
              onPress={saveAssistedName}
              disabled={savingAssisted}
              accessibilityRole="button"
              accessibilityLabel="Save assisted person name"
            >
              {savingAssisted ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Save size={14} color={colors.onPrimary} />
              )}
            </TouchableOpacity>
          </View>
        )}

        {(!!profile?.date_of_birth || !!profile?.phone || !!udidNumber) && (
          <Text style={{ color: colors.textSecondary, fontSize: scaleFont(12.5) }}>
            {[
              profile?.date_of_birth ? `DOB: ${profile.date_of_birth}` : null,
              profile?.phone ? `Phone: ${profile.phone}` : null,
              udidNumber ? `UDID: ${udidNumber}` : null,
            ]
              .filter(Boolean)
              .join('  ·  ')}
          </Text>
        )}

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={styles.row}>
          <Accessibility size={18} color={colors.text} />
          <Text style={[styles.title, { color: colors.text, fontSize: scaleFont(15) }]}>Disability Profile</Text>
        </View>
        <Text style={{ color: colors.textMuted, fontSize: scaleFont(13) }}>
          Only the assistive features for these disabilities are shown in the app.
        </Text>
        <View style={styles.chips}>
          {DISABILITY_OPTIONS.map((d) => {
            const on = selected.includes(d.id);
            return (
              <TouchableOpacity
                key={d.id}
                onPress={() => setSelected((cur) => (on ? cur.filter((x) => x !== d.id) : [...cur, d.id]))}
                style={[
                  styles.chip,
                  { backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.border },
                ]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
              >
                {on && <Check size={14} color={colors.onPrimary} />}
                <Text style={{ color: on ? colors.onPrimary : colors.text, fontWeight: '600', fontSize: scaleFont(13) }}>
                  {d.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {dirty && (
          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: selected.length ? 1 : 0.5 }]}
            onPress={save}
            disabled={saving || !selected.length}
            accessibilityRole="button"
          >
            {saving ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={{ color: colors.onPrimary, fontWeight: '700' }}>Save disability profile</Text>
            )}
          </TouchableOpacity>
        )}
        {message && (
          <Text style={{ color: message.ok ? colors.success : colors.sos, fontSize: scaleFont(13) }}>{message.text}</Text>
        )}
      </View>

      {guardian && (
        <View style={card}>
          <View style={styles.row}>
            <Users size={18} color={colors.text} />
            <Text style={[styles.title, { color: colors.text, fontSize: scaleFont(16), flex: 1 }]}>
              {accountType === 'guardian' ? 'Primary Guardian' : 'Guardian / Coordinator Contact'}
            </Text>
          </View>
          <Text style={{ color: colors.text, fontSize: scaleFont(15), fontWeight: '600' }}>
            {guardian.full_name} · {guardian.relationship}
          </Text>
          <Text
            style={{ color: colors.textSecondary, fontSize: scaleFont(13) }}
            onPress={() => Linking.openURL(`tel:${guardian.phone}`)}
          >
            {guardian.phone}
            {guardian.email ? `  ·  ${guardian.email}` : ''}
          </Text>
          {!!guardian.address && (
            <Text style={{ color: colors.textMuted, fontSize: scaleFont(12) }}>{guardian.address}</Text>
          )}
        </View>
      )}

      {ngo && (
        <View style={card}>
          <View style={styles.row}>
            <Building2 size={18} color={colors.text} />
            <Text style={[styles.title, { color: colors.text, fontSize: scaleFont(16), flex: 1 }]}>
              {accountType === 'ngo' ? 'Primary NGO' : 'Affiliated NGO'}
            </Text>
            <Text
              style={[
                styles.badge,
                { backgroundColor: STATUS_STYLE[ngo.verification_status].bg, color: STATUS_STYLE[ngo.verification_status].fg },
              ]}
            >
              {STATUS_STYLE[ngo.verification_status].label}
            </Text>
          </View>
          <Text style={{ color: colors.text, fontSize: scaleFont(15), fontWeight: '600' }}>{ngo.ngo_name}</Text>
          {!!ngo.contact_person && (
            <Text style={{ color: colors.textSecondary, fontSize: scaleFont(13) }}>
              Coordinator: {ngo.contact_person}
              {ngo.phone ? `  ·  ${ngo.phone}` : ''}
            </Text>
          )}
          {!!ngo.office_address && (
            <Text style={{ color: colors.textSecondary, fontSize: scaleFont(13) }}>{ngo.office_address}</Text>
          )}
          {ngo.office_latitude != null && ngo.office_longitude != null && (
            <Text
              style={{ color: colors.accent, fontWeight: '700', fontSize: scaleFont(13) }}
              onPress={() => Linking.openURL(`https://maps.google.com/?q=${ngo.office_latitude},${ngo.office_longitude}`)}
              accessibilityRole="link"
            >
              Office location: {Number(ngo.office_latitude).toFixed(5)}, {Number(ngo.office_longitude).toFixed(5)} · View on map
            </Text>
          )}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 12, marginBottom: 16 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontWeight: '700' },
  iconBtn: { padding: 6 },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  editInput: { flex: 1, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  saveSmallBtn: { padding: 10, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, minHeight: 40 },
  saveBtn: { minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  badge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
});
