import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Alert,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import {
  CheckCircle2,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  UserPlus,
} from 'lucide-react-native';

import * as Haptics from '../utils/haptics';
import { useAppTheme } from '../theme/ThemeContext';
import { useUserStore } from '../store/userStore';
import { EmergencyContact, safetyService, SosEvent } from '../services/supabase/safety';
import { api } from '../services/api';

type WorkflowMode = 'test' | 'live';

export const SafetyScreen: React.FC = () => {
  const { colors, scaleFont, isHighContrast } = useAppTheme();
  const user = useUserStore((s) => s.user);
  const displayName = useUserStore((s) => s.displayName || s.assistedPersonName || 'User');
  const language = useUserStore((s) => s.language || 'en-US');

  const [mode, setMode] = useState<WorkflowMode>('test');
  const [note, setNote] = useState('');
  const [locationConsent, setLocationConsent] = useState(false);
  const [permissionStatus, setPermissionStatus] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [coords, setCoords] = useState<{ latitude: number; longitude: number; accuracy?: number | null } | null>(null);
  const [loadingGps, setLoadingGps] = useState(false);

  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [events, setEvents] = useState<SosEvent[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Add contact form
  const [contactName, setContactName] = useState('');
  const [contactRelation, setContactRelation] = useState('Family');
  const [contactPhone, setContactPhone] = useState('');
  const [makePrimary, setMakePrimary] = useState(true);
  const [addingContact, setAddingContact] = useState(false);

  // 2-step confirmation modal
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [guardianEmail, setGuardianEmail] = useState<string | null>(null);
  const [autoCallAfterSos, setAutoCallAfterSos] = useState(false);

  const primaryContact = contacts.find((c) => c.is_primary) || contacts[0] || null;

  const loadSafetyData = useCallback(async () => {
    if (!user?.id) {
      setLoadingData(false);
      return;
    }
    setLoadingData(true);
    const [contactsRes, eventsRes, gEmail] = await Promise.all([
      safetyService.getContacts(user.id),
      safetyService.getSosEvents(user.id),
      safetyService.getGuardianEmail(user.id),
    ]);
    setGuardianEmail(gEmail || user?.email || null);
    let list = contactsRes.data;
    if (list.length === 0) {
      const imported = await safetyService.importOnboardingGuardian(user.id);
      if (imported.data) list = [imported.data];
    }
    setContacts(list);
    setEvents(eventsRes.data);
    setLoadingData(false);
  }, [user?.id]);

  const checkExistingLocationPermission = useCallback(async () => {
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      setPermissionStatus(perm.granted ? 'granted' : 'denied');
      if (perm.granted) setLocationConsent(true);
    } catch {}
  }, []);

  useEffect(() => {
    loadSafetyData();
    checkExistingLocationPermission();
  }, [loadSafetyData, checkExistingLocationPermission]);

  const fetchGps = useCallback(async () => {
    setLoadingGps(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      setPermissionStatus(perm.granted ? 'granted' : 'denied');
      if (!perm.granted) {
        setLocationConsent(false);
        Alert.alert('Location Permission Needed', 'Allow location access to attach GPS coordinates to SOS alerts.');
        setLoadingGps(false);
        return null;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const next = {
        latitude: Number(pos.coords.latitude.toFixed(6)),
        longitude: Number(pos.coords.longitude.toFixed(6)),
        accuracy: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null,
      };
      setCoords(next);
      setLocationConsent(true);
      return next;
    } catch (e: any) {
      Alert.alert('GPS Error', e?.message || 'Could not read GPS location.');
      return null;
    } finally {
      setLoadingGps(false);
    }
  }, []);

  const handleToggleLocation = async (val: boolean) => {
    setLocationConsent(val);
    if (val) {
      await fetchGps();
    }
  };

  const openSosConfirm = () => {
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } catch {}
    Vibration.vibrate([0, 180, 80, 180]);
    Speech.stop();
    Speech.speak(
      mode === 'test'
        ? 'Safe test mode selected. Confirm to log a drill without sending any message.'
        : 'Confirm emergency SOS to prepare alert message and call options.',
      { language }
    );
    setConfirmVisible(true);
  };

  const buildSosBody = (gps: { latitude: number; longitude: number } | null) => {
    const customNote = note.trim() ? ` Note: ${note.trim()}` : '';
    const mapPart =
      gps && (gps.latitude !== 0 || gps.longitude !== 0)
        ? ` Location: https://maps.google.com/?q=${gps.latitude},${gps.longitude}`
        : '';
    return `EMERGENCY SOS from ${displayName}.${customNote}${mapPart}`;
  };

  const handleConfirmSos = async () => {
    if (!user?.id) {
      Alert.alert('Sign In Required', 'Please sign in to log SOS events.');
      return;
    }
    setSubmitting(true);
    try {
      let currentCoords = coords;
      if (locationConsent && !currentCoords) {
        currentCoords = await fetchGps();
      }
      const lat = currentCoords?.latitude ?? 0;
      const lng = currentCoords?.longitude ?? 0;

      if (mode === 'test') {
        const { data, error } = await safetyService.recordSosEvent(user.id, {
          latitude: lat,
          longitude: lng,
          status: 'cancelled',
          contactsNotified: 0,
        });
        if (error) throw error;
        if (data) setEvents((prev) => [data, ...prev]);
        setConfirmVisible(false);
        setBannerMessage('Safe Test Drill logged. No real SMS or call was sent.');
        Speech.speak('Safe test drill recorded. No real alert was sent.', { language });
        return;
      }

      if (contacts.length === 0) {
        Alert.alert('No Trusted Contacts', 'Add at least one trusted contact before sending an SMS alert.');
        setSubmitting(false);
        return;
      }

      const { data, error } = await safetyService.recordSosEvent(user.id, {
        latitude: lat,
        longitude: lng,
        status: 'dispatched',
        contactsNotified: contacts.length,
      });
      if (error) throw error;
      if (data) setEvents((prev) => [data, ...prev]);

      const dispatchRes = await api.safety.dispatchSos({
        userName: displayName,
        note,
        latitude: lat,
        longitude: lng,
        guardianEmail: guardianEmail || user?.email || null,
        contacts: contacts.map((c) => ({ name: c.name, phone: c.phone, is_primary: c.is_primary })),
        placeVoiceCall: autoCallAfterSos,
      });

      const statusNotes: string[] = [];
      if (dispatchRes.emailSent) statusNotes.push('Email sent');
      if (dispatchRes.smsSentCount > 0) statusNotes.push(`${dispatchRes.smsSentCount} SMS sent`);
      if (dispatchRes.callPlaced) statusNotes.push('Voice call placed');

      setConfirmVisible(false);

      if (dispatchRes.smsSentCount === 0) {
        const phones = ((primaryContact || contacts[0]).phone || '').replace(/[^\d+]/g, '');
        const body = encodeURIComponent(buildSosBody(currentCoords));
        const sep = Platform.OS === 'ios' ? '&' : '?';
        const smsUrl = `sms:${phones}${sep}body=${body}`;
        const prefix = statusNotes.length ? `${statusNotes.join(' · ')}. ` : '';
        setBannerMessage(`${prefix}Opening SMS handoff for ${contacts.length} contact(s)...`);
        if (dispatchRes.emailSent) Alert.alert('SOS Email Sent', `Emergency email sent to ${guardianEmail || user?.email || 'guardian'}.`);
        await Linking.openURL(smsUrl);
      } else {
        setBannerMessage(`SOS sent automatically (${statusNotes.join(' · ')}).`);
        if (autoCallAfterSos && !dispatchRes.callPlaced && primaryContact) {
          await handleCallContact(primaryContact.phone);
        }
      }
    } catch (e: any) {
      Alert.alert('SOS Error', e?.message || 'Could not complete SOS workflow.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCallContact = async (phone: string) => {
    const cleaned = phone.replace(/[^\d+]/g, '');
    if (!cleaned) return;
    try {
      await Linking.openURL(`tel:${cleaned}`);
    } catch {
      Alert.alert('Call Unavailable', `Could not open dialer for ${phone}`);
    }
  };

  const handleAddContact = async () => {
    if (!user?.id) return;
    if (!contactName.trim() || !contactPhone.trim()) {
      Alert.alert('Missing Details', 'Enter both the contact full name and phone number.');
      return;
    }
    setAddingContact(true);
    const { data, error } = await safetyService.addContact(user.id, {
      name: contactName,
      phone: contactPhone,
      relationship: contactRelation,
      isPrimary: makePrimary || contacts.length === 0,
    });
    setAddingContact(false);
    if (error) {
      Alert.alert('Could Not Add Contact', error.message);
      return;
    }
    if (data) {
      setContactName('');
      setContactPhone('');
      setContactRelation('Family');
      await loadSafetyData();
    }
  };

  const handleSetPrimary = async (id: string) => {
    if (!user?.id) return;
    const { error } = await safetyService.setPrimaryContact(user.id, id);
    if (error) Alert.alert('Error', error.message);
    else await loadSafetyData();
  };

  const handleDeleteContact = async (id: string) => {
    if (!user?.id) return;
    const { error } = await safetyService.deleteContact(user.id, id);
    if (error) Alert.alert('Error', error.message);
    else await loadSafetyData();
  };

  const handleResolveEvent = async (id: string) => {
    if (!user?.id) return;
    const { error } = await safetyService.updateSosStatus(user.id, id, 'resolved');
    if (error) Alert.alert('Error', error.message);
    else await loadSafetyData();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={90}>
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Text style={[styles.pageTitle, { color: colors.text, fontSize: scaleFont(24) }]}>Safety Assist</Text>
      <Text style={[styles.subtitle, { color: colors.textMuted, fontSize: scaleFont(13) }]}>
        Trusted emergency contacts, consented GPS sharing, and 2-step SOS alerts.
      </Text>

      {bannerMessage && (
        <View style={[styles.banner, { backgroundColor: colors.surfaceContainer, borderColor: colors.primary }]}>
          <CheckCircle2 size={18} color={colors.primary} />
          <Text style={[styles.bannerText, { color: colors.text, fontSize: scaleFont(13) }]}>{bannerMessage}</Text>
        </View>
      )}

      {/* 1. SOS Workflow Card */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surface,
            borderColor: isHighContrast ? colors.sos : colors.border,
          },
        ]}
      >
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: colors.text, fontSize: scaleFont(16) }]}>SOS Workflow Mode</Text>
          <View
            style={[
              styles.badge,
              { backgroundColor: mode === 'test' ? colors.surfaceContainerHigh : colors.sosContainer },
            ]}
          >
            <Text
              style={{
                color: mode === 'test' ? colors.primary : colors.sos,
                fontSize: scaleFont(11),
                fontWeight: '700',
              }}
            >
              {mode === 'test' ? 'Safe Test Mode' : 'SMS & Call Mode'}
            </Text>
          </View>
        </View>

        <View style={styles.modeRow}>
          <TouchableOpacity activeOpacity={0.85}
            style={[
              styles.modeBtn,
              {
                backgroundColor: mode === 'test' ? colors.primary : colors.surfaceContainerLow,
                borderColor: colors.border,
              },
            ]}
            onPress={() => setMode('test')}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === 'test' }}
          >
            <Text style={{ color: mode === 'test' ? colors.onPrimary : colors.text, fontWeight: '700', fontSize: scaleFont(13) }}>
              Safe Test Mode
            </Text>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={0.85}
            style={[
              styles.modeBtn,
              {
                backgroundColor: mode === 'live' ? colors.sos : colors.surfaceContainerLow,
                borderColor: colors.border,
              },
            ]}
            onPress={() => setMode('live')}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === 'live' }}
          >
            <Text style={{ color: mode === 'live' ? '#FFFFFF' : colors.text, fontWeight: '700', fontSize: scaleFont(13) }}>
              SMS Handoff Mode
            </Text>
          </TouchableOpacity>
        </View>

        <TextInput
          style={[
            styles.input,
            { backgroundColor: colors.surfaceContainerLow, color: colors.text, borderColor: colors.border, fontSize: scaleFont(14) },
          ]}
          placeholder="Optional emergency note (e.g., Need medical help)"
          placeholderTextColor={colors.textMuted}
          value={note}
          onChangeText={setNote}
        />

        {mode === 'live' && (
          <View style={styles.rowBetween}>
            <Text style={{ flex: 1, color: colors.text, fontSize: scaleFont(12) }}>
              Call Primary Contact automatically / open dialer after SOS
            </Text>
            <Switch value={autoCallAfterSos} onValueChange={setAutoCallAfterSos} />
          </View>
        )}

        <TouchableOpacity activeOpacity={0.85}
          style={[styles.sosButton, { backgroundColor: colors.sos }]}
          onPress={openSosConfirm}
          onLongPress={openSosConfirm}
          delayLongPress={1500}
          accessibilityRole="button"
          accessibilityLabel="Emergency SOS, tap or hold for 2-step confirmation"
        >
          <ShieldAlert size={28} color="#FFFFFF" />
          <View style={styles.sosBtnTextWrap}>
            <Text style={[styles.sosBtnTitle, { fontSize: scaleFont(17) }]}>EMERGENCY SOS</Text>
            <Text style={[styles.sosBtnSub, { fontSize: scaleFont(12) }]}>
              {mode === 'test'
                ? 'Tap or hold for 2-step confirmation (No real alert sent)'
                : 'Tap or hold for 2-step confirmation (Prepares SMS + Call)'}
            </Text>
          </View>
        </TouchableOpacity>

        {primaryContact && (
          <TouchableOpacity activeOpacity={0.85}
            style={[styles.callPrimaryBtn, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}
            onPress={() => handleCallContact(primaryContact.phone)}
            accessibilityRole="button"
            accessibilityLabel={`Call primary contact ${primaryContact.name}`}
          >
            <Phone size={16} color={colors.primary} />
            <Text style={[styles.callPrimaryText, { color: colors.text, fontSize: scaleFont(13) }]}>
              Call Primary: {primaryContact.name} ({primaryContact.phone})
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* 2. Consented Location Sharing */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={[styles.cardTitle, { color: colors.text, fontSize: scaleFont(15) }]}>
              Consented Location Sharing
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: scaleFont(12), marginTop: 2 }}>
              Permission: {permissionStatus === 'granted' ? 'Granted' : permissionStatus === 'denied' ? 'Not granted' : 'Not checked'}
            </Text>
          </View>
          <Switch value={locationConsent} onValueChange={handleToggleLocation} />
        </View>

        {coords && (
          <Text style={{ color: colors.text, fontSize: scaleFont(12), marginTop: 8 }}>
            GPS: {coords.latitude}, {coords.longitude}
            {coords.accuracy ? ` (±${coords.accuracy}m)` : ''}
          </Text>
        )}

        <TouchableOpacity activeOpacity={0.85}
          style={[styles.secondaryBtn, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}
          onPress={fetchGps}
          disabled={loadingGps}
        >
          {loadingGps ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <MapPin size={16} color={colors.primary} />
          )}
          <Text style={{ color: colors.text, fontWeight: '600', fontSize: scaleFont(13) }}>
            Refresh GPS Preview
          </Text>
        </TouchableOpacity>
      </View>

      {/* 3. Trusted Emergency Contacts */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.rowStart}>
          <UserPlus size={18} color={colors.primary} />
          <Text style={[styles.cardTitle, { color: colors.text, fontSize: scaleFont(15) }]}>
            Trusted Emergency Contacts ({contacts.length})
          </Text>
        </View>

        <TextInput
          style={[
            styles.input,
            { backgroundColor: colors.surfaceContainerLow, color: colors.text, borderColor: colors.border, fontSize: scaleFont(14) },
          ]}
          placeholder="Contact full name"
          placeholderTextColor={colors.textMuted}
          value={contactName}
          onChangeText={setContactName}
        />

        <View style={styles.splitRow}>
          <TextInput
            style={[
              styles.input,
              { flex: 1, backgroundColor: colors.surfaceContainerLow, color: colors.text, borderColor: colors.border, fontSize: scaleFont(14) },
            ]}
            placeholder="Relationship (e.g. Family)"
            placeholderTextColor={colors.textMuted}
            value={contactRelation}
            onChangeText={setContactRelation}
          />
          <TextInput
            style={[
              styles.input,
              { flex: 1.3, backgroundColor: colors.surfaceContainerLow, color: colors.text, borderColor: colors.border, fontSize: scaleFont(14) },
            ]}
            placeholder="Phone number"
            placeholderTextColor={colors.textMuted}
            keyboardType="phone-pad"
            value={contactPhone}
            onChangeText={setContactPhone}
          />
        </View>

        <View style={styles.rowBetween}>
          <Text style={{ color: colors.text, fontSize: scaleFont(13) }}>Mark as Primary Contact</Text>
          <Switch value={makePrimary} onValueChange={setMakePrimary} />
        </View>

        <TouchableOpacity activeOpacity={0.85}
          style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
          onPress={handleAddContact}
          disabled={addingContact}
        >
          {addingContact ? (
            <ActivityIndicator size="small" color={colors.onPrimary} />
          ) : (
            <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: scaleFont(14) }}>
              + Add Trusted Contact
            </Text>
          )}
        </TouchableOpacity>

        {loadingData ? (
          <ActivityIndicator style={{ marginTop: 10 }} color={colors.primary} />
        ) : contacts.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: scaleFont(13), marginTop: 6 }}>
            No emergency contacts added yet.
          </Text>
        ) : (
          <View style={styles.list}>
            {contacts.map((c) => (
              <View
                key={c.id}
                style={[styles.listItem, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: scaleFont(14) }}>
                    {c.name} {c.is_primary ? '• Primary' : ''}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: scaleFont(12) }}>
                    {c.relationship} • {c.phone}
                  </Text>
                </View>
                <TouchableOpacity activeOpacity={0.85} onPress={() => handleCallContact(c.phone)} style={styles.iconBtn} accessibilityLabel={`Call ${c.name}`}>
                  <Phone size={16} color={colors.primary} />
                </TouchableOpacity>
                {!c.is_primary && (
                  <TouchableOpacity activeOpacity={0.85} onPress={() => handleSetPrimary(c.id)} style={styles.iconBtn} accessibilityLabel={`Set ${c.name} as primary`}>
                    <Star size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity activeOpacity={0.85} onPress={() => handleDeleteContact(c.id)} style={styles.iconBtn} accessibilityLabel={`Delete ${c.name}`}>
                  <Trash2 size={16} color={colors.sos} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}
      </View>

      {/* 4. Emergency Workflow History */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <Text style={[styles.cardTitle, { color: colors.text, fontSize: scaleFont(15) }]}>
            Emergency Workflow History ({events.length})
          </Text>
          <TouchableOpacity activeOpacity={0.85} onPress={loadSafetyData} accessibilityLabel="Refresh SOS history">
            <RefreshCw size={16} color={colors.primary} />
          </TouchableOpacity>
        </View>

        {events.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: scaleFont(13) }}>
            No SOS tests or alerts recorded yet.
          </Text>
        ) : (
          <View style={styles.list}>
            {events.map((ev) => {
              const isTestDrill = ev.status === 'cancelled' && ev.contacts_notified === 0;
              return (
                <View
                  key={ev.id}
                  style={[styles.listItem, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: ev.status === 'dispatched' ? colors.sos : colors.text, fontWeight: '700', fontSize: scaleFont(13) }}>
                      {isTestDrill ? 'SAFE TEST DRILL' : ev.status.toUpperCase()} • {ev.contacts_notified} notified
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: scaleFont(11) }}>
                      {new Date(ev.created_at).toLocaleString()} • GPS {ev.latitude}, {ev.longitude}
                    </Text>
                  </View>
                  {ev.status === 'dispatched' && (
                    <TouchableOpacity activeOpacity={0.85}
                      style={[styles.resolveBtn, { borderColor: colors.primary }]}
                      onPress={() => handleResolveEvent(ev.id)}
                    >
                      <Text style={{ color: colors.primary, fontWeight: '700', fontSize: scaleFont(11) }}>Resolve</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* 5. Safety Disclaimer */}
      <View style={[styles.card, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}>
        <View style={styles.rowStart}>
          <ShieldCheck size={18} color={colors.primary} />
          <Text style={{ flex: 1, color: colors.textMuted, fontSize: scaleFont(12), lineHeight: 18 }}>
            Safety Assist requires explicit 2-step confirmation before preparing an SOS message and never sends real emergency messages during Safe Test Mode.
          </Text>
        </View>
      </View>

      {/* 2-Step Confirmation Modal */}
      <Modal visible={confirmVisible} transparent animationType="fade" onRequestClose={() => setConfirmVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.cardTitle, { color: colors.text, fontSize: scaleFont(18) }]}>
              {mode === 'test' ? 'Confirm Safe Test Drill' : 'Confirm Emergency SOS'}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: scaleFont(13), lineHeight: 19 }}>
              {mode === 'test'
                ? 'This will record a safe drill in Supabase history without sending any SMS or calling anyone.'
                : `This will log an SOS event and open your SMS app for ${contacts.length} trusted contact(s)${
                    locationConsent ? ' with your GPS location' : ''
                  }.`}
            </Text>

            {primaryContact && mode === 'live' && (
              <TouchableOpacity activeOpacity={0.85}
                style={[styles.secondaryBtn, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}
                onPress={() => handleCallContact(primaryContact.phone)}
              >
                <Phone size={16} color={colors.primary} />
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: scaleFont(13) }}>
                  Call {primaryContact.name} First
                </Text>
              </TouchableOpacity>
            )}

            <View style={styles.modeRow}>
              <TouchableOpacity activeOpacity={0.85}
                style={[styles.modeBtn, { backgroundColor: colors.surfaceContainerHigh, borderColor: colors.border }]}
                onPress={() => setConfirmVisible(false)}
                disabled={submitting}
              >
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: scaleFont(14) }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity activeOpacity={0.85}
                style={[styles.modeBtn, { backgroundColor: mode === 'test' ? colors.primary : colors.sos, borderColor: 'transparent' }]}
                onPress={handleConfirmSos}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <View style={styles.rowStart}>
                    <MessageSquare size={15} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: scaleFont(14) }}>
                      {mode === 'test' ? 'Run Safe Test' : 'Send SOS'}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  pageTitle: { fontWeight: '800' },
  subtitle: { lineHeight: 19, marginTop: -6 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14, borderWidth: 1 },
  bannerText: { flex: 1, fontWeight: '600' },
  card: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 10 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { fontWeight: '700' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  modeRow: { flexDirection: 'row', gap: 10 },
  modeBtn: { flex: 1, minHeight: 44, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  splitRow: { flexDirection: 'row', gap: 8 },
  sosButton: { borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  sosBtnTextWrap: { flex: 1, flexShrink: 1 },
  sosBtnTitle: { color: '#FFFFFF', fontWeight: '800', letterSpacing: 0.4 },
  sosBtnSub: { color: 'rgba(255,255,255,0.92)', marginTop: 2, flexShrink: 1 },
  callPrimaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 11, borderRadius: 12, borderWidth: 1 },
  callPrimaryText: { fontWeight: '700' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowStart: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 11, borderRadius: 12, borderWidth: 1 },
  primaryBtn: { minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  list: { gap: 8, marginTop: 4 },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, borderWidth: 1 },
  iconBtn: { padding: 6 },
  resolveBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { borderRadius: 20, borderWidth: 1, padding: 18, gap: 12 },
});
