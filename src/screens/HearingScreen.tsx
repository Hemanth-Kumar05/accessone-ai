import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import {
  Mic,
  MicOff,
  StopCircle,
  Copy,
  Save,
  Trash2,
  Globe,
  Volume2,
  Bell,
  CheckCircle2,
  AlertCircle,
  Activity,
  X,
} from 'lucide-react-native';
import { useIsFocused } from '@react-navigation/native';
import { useAppTheme } from '../theme/ThemeContext';
import { useHearingStore, SoundRadarEvent } from '../store/hearingStore';
import { useUserStore } from '../store/userStore';
import { SoundRadar } from '../components/SoundRadar';
import { WaveformBar } from '../components/WaveformBar';
import { getLocalizedSoundTitle, useT } from '../i18n/translations';

const SUPPORTED_LANGUAGES = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'hi-IN', label: 'हिन्दी' },
  { code: 'pa-IN', label: 'ਪੰਜਾਬੀ' },
  { code: 'es-ES', label: 'Español' },
  { code: 'ta-IN', label: 'தமிழ்' },
  { code: 'fr-FR', label: 'Français' },
];

export const HearingScreen: React.FC = () => {
  const isFocused = useIsFocused();
  const { colors, scaleFont } = useAppTheme();
  const { t, lang } = useT();
  const appLanguage = useUserStore((s) => s.language);
  const setAppLanguage = useUserStore((s) => s.setLanguage);

  const isListening = useHearingStore((s) => s.isListening);
  const isPaused = useHearingStore((s) => s.isPaused);
  const recordingStatus = useHearingStore((s) => s.recordingStatus);
  const ambientDb = useHearingStore((s) => s.ambientDb);
  const micLevel = useHearingStore((s) => s.micLevel);
  const isSpeechActive = useHearingStore((s) => s.isSpeechActive);
  const ancEnabled = useHearingStore((s) => s.ancEnabled);
  const transcripts = useHearingStore((s) => s.transcripts);
  const soundEvents = useHearingStore((s) => s.soundEvents);
  const activeAlert = useHearingStore((s) => s.activeAlert);
  const selectedCaptionSize = useHearingStore((s) => s.selectedCaptionSize);
  const selectedLanguage = useHearingStore((s) => s.selectedLanguage);
  const errorMessage = useHearingStore((s) => s.errorMessage);
  const liveInterimText = useHearingStore((s) => s.liveInterimText);

  const setCaptionSize = useHearingStore((s) => s.setCaptionSize);
  const setLanguage = useHearingStore((s) => s.setLanguage);
  const toggleAnc = useHearingStore((s) => s.toggleAnc);
  const toggleListening = useHearingStore((s) => s.toggleListening);
  const startListening = useHearingStore((s) => s.startListening);
  const stopSession = useHearingStore((s) => s.stopSession);
  const clearTranscripts = useHearingStore((s) => s.clearTranscripts);
  const copyTranscript = useHearingStore((s) => s.copyTranscript);
  const saveTranscript = useHearingStore((s) => s.saveTranscript);
  const triggerMockSoundEvent = useHearingStore((s) => s.triggerMockSoundEvent);
  const dismissAlert = useHearingStore((s) => s.dismissAlert);
  const cleanup = useHearingStore((s) => s.cleanup);

  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isFocused && isListening) {
      toggleListening();
    }
  }, [isFocused, isListening, toggleListening]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      cleanup();
    };
  }, []);

  const showNotification = (msg: string) => {
    setFeedbackMessage(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setFeedbackMessage(null);
    }, 3000);
  };

  const handleCopy = async () => {
    if (transcripts.length === 0) {
      showNotification('No transcripts to copy yet.');
      return;
    }
    const success = await copyTranscript();
    if (success) {
      showNotification('Transcript copied to clipboard.');
    }
  };

  const handleSave = async () => {
    if (transcripts.length === 0) {
      showNotification('No transcripts to save.');
      return;
    }
    const { copied, savedCloud } = await saveTranscript();
    if (savedCloud && copied) {
      showNotification('Saved to activity records & copied to clipboard.');
    } else if (copied) {
      showNotification('Transcript copied to clipboard.');
    } else if (savedCloud) {
      showNotification('Transcript saved to activity records.');
    }
  };

  const handleClear = () => {
    clearTranscripts();
    showNotification('Captions and radar alerts cleared.');
  };

  const handleLanguageSelect = (code: string, label: string) => {
    setLanguage(code);
    if (code === 'en-US' || code === 'hi-IN' || code === 'pa-IN') {
      setAppLanguage(code);
    }
    showNotification(`${t('hearingLangLabel')}: ${label}`);
  };

  const handleSelectRadarEvent = (ev: SoundRadarEvent) => {
    showNotification(`${ev.title} (${ev.db} dB) • ${ev.direction} at ${ev.time}`);
  };

  const getCaptionFontSize = () => {
    switch (selectedCaptionSize) {
      case 'md':
        return scaleFont(14);
      case 'xl':
        return scaleFont(20);
      case 'lg':
      default:
        return scaleFont(16);
    }
  };

  const getStatusLabel = () => {
    if (recordingStatus === 'transcribing') {
      return t('hearingStatusSpeech');
    }
    if (recordingStatus === 'recording') {
      if (isSpeechActive) return `${t('hearingStatusSpeech')} • ${selectedLanguage.toUpperCase()}`;
      return `${t('hearingStatusAmbient')} • ${selectedLanguage.toUpperCase()}`;
    }
    if (recordingStatus === 'paused') {
      return t('hearingStatusPaused');
    }
    if (recordingStatus === 'error') {
      return t('offline');
    }
    return t('hearingStatusIdle');
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      {/* Active Environmental Sound Alert Banner */}
      {activeAlert && (
        <View
          style={[styles.activeAlertBanner, { backgroundColor: colors.sosContainer, borderColor: colors.sos }]}
          accessibilityLiveRegion="assertive"
        >
          <Bell size={18} color={colors.sos} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.activeAlertTitle, { color: colors.sos, fontSize: scaleFont(11) }]}>
              SOUND ALERT DETECTED
            </Text>
            <Text style={[styles.activeAlertBody, { color: colors.text, fontSize: scaleFont(13) }]}>
              {activeAlert}
            </Text>
          </View>
          <TouchableOpacity
            onPress={dismissAlert}
            style={[styles.dismissAlertBtn, { backgroundColor: colors.surface }]}
            accessibilityLabel="Dismiss active sound alert"
            accessibilityRole="button"
          >
            <X size={16} color={colors.sos} />
          </TouchableOpacity>
        </View>
      )}

      {/* Feedback Notification Toast */}
      {feedbackMessage && (
        <View style={[styles.feedbackBanner, { backgroundColor: colors.primaryContainer, borderColor: colors.primaryContainer }]}>
          <CheckCircle2 size={15} color={colors.onPrimary} />
          <Text style={[styles.feedbackText, { color: colors.onPrimary, fontSize: scaleFont(12) }]}>
            {feedbackMessage}
          </Text>
        </View>
      )}

      {/* Error / Permission Banner */}
      {errorMessage && (
        <View style={[styles.errorBanner, { backgroundColor: colors.sosContainer, borderColor: colors.sos }]}>
          <AlertCircle size={16} color={colors.sos} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.errorTitle, { color: colors.sos, fontSize: scaleFont(12) }]}>
              {errorMessage}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.retryBtn, { backgroundColor: colors.sos }]}
            onPress={() => startListening()}
            accessibilityLabel="Retry microphone connection"
            accessibilityRole="button"
          >
            <Text style={[styles.retryText, { fontSize: scaleFont(10) }]}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 1. Status & Live Environmental Telemetry Bar */}
      <View
        style={[
          styles.telemetryCard,
          { backgroundColor: colors.surface, borderColor: isSpeechActive ? colors.primary : colors.border },
        ]}
      >
        <View style={styles.telemetryTopRow}>
          <View style={styles.telemetryStatusGroup}>
            <View style={styles.pulseBox}>
              <View
                style={[
                  styles.pingCircle,
                  {
                    backgroundColor: isSpeechActive
                      ? '#22C55E'
                      : isListening
                      ? colors.primary
                      : colors.textMuted,
                  },
                ]}
              />
              <View
                style={[
                  styles.activeDot,
                  {
                    backgroundColor: isSpeechActive
                      ? '#22C55E'
                      : isListening
                      ? colors.primary
                      : colors.textMuted,
                  },
                ]}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[
                  styles.statusTitle,
                  {
                    color: isSpeechActive
                      ? '#15803D'
                      : isListening
                      ? colors.primary
                      : colors.textSecondary,
                    fontSize: scaleFont(12),
                  },
                ]}
              >
                {getStatusLabel()}
              </Text>
              <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.statusSub, { color: colors.textMuted, fontSize: scaleFont(11) }]}>
                {isListening
                  ? liveInterimText || (isSpeechActive ? 'Voice detected — capturing phrase...' : 'Auto-detects speech pauses for instant captions')
                  : 'Tap Start to begin live captioning & sound alerts'}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.dbBadge,
              {
                backgroundColor: ambientDb >= 75 ? colors.sosContainer : colors.surfaceContainerLow,
                borderColor: ambientDb >= 75 ? colors.sos : colors.border,
              },
            ]}
          >
            <Activity size={14} color={ambientDb >= 75 ? colors.sos : colors.primary} />
            <Text
              style={[
                styles.dbText,
                { color: ambientDb >= 75 ? colors.sos : colors.text, fontSize: scaleFont(11) },
              ]}
            >
              {ambientDb} dB
            </Text>
          </View>
        </View>

        {/* Quick Accessibility Ribbon: Caption Sizes & Start/Pause/Resume */}
        <View style={[styles.ribbonRow, { borderTopColor: colors.border }]}>
          <View style={styles.sizeGroup}>
            <Text style={[styles.sizeLabel, { color: colors.textMuted, fontSize: scaleFont(11) }]}>
              Text Size:
            </Text>
            {(['md', 'lg', 'xl'] as const).map((sz) => (
              <TouchableOpacity
                key={sz}
                style={[
                  styles.sizePill,
                  selectedCaptionSize === sz
                    ? { backgroundColor: colors.primary }
                    : { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border },
                ]}
                onPress={() => setCaptionSize(sz)}
                accessibilityLabel={`Set caption text size to ${sz.toUpperCase()}`}
                accessibilityRole="button"
              >
                <Text
                  style={[
                    styles.sizePillText,
                    {
                      color: selectedCaptionSize === sz ? colors.onPrimary : colors.text,
                      fontWeight: selectedCaptionSize === sz ? '700' : '500',
                    },
                  ]}
                >
                  {sz.toUpperCase()}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Start / Pause / Resume Toggle Button */}
          <TouchableOpacity
            style={[
              styles.micToggleBtn,
              { backgroundColor: isListening ? colors.primary : colors.surfaceContainerHigh },
            ]}
            onPress={toggleListening}
            accessibilityLabel={isListening ? 'Pause Listening' : isPaused ? 'Resume Listening' : 'Start Listening'}
            accessibilityHint="Toggles live microphone capture and speech recognition"
            accessibilityRole="switch"
            accessibilityState={{ checked: isListening }}
          >
            {isListening ? (
              <>
                <Mic size={16} color={colors.onPrimary} />
                <Text style={[styles.micToggleText, { color: colors.onPrimary, fontSize: scaleFont(12) }]}>
                  Pause
                </Text>
              </>
            ) : isPaused ? (
              <>
                <MicOff size={16} color={colors.text} />
                <Text style={[styles.micToggleText, { color: colors.text, fontSize: scaleFont(12) }]}>
                  Resume
                </Text>
              </>
            ) : (
              <>
                <Mic size={16} color={colors.text} />
                <Text style={[styles.micToggleText, { color: colors.text, fontSize: scaleFont(12) }]}>
                  Start
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* 2. Language Selection Ribbon */}
      <View style={[styles.langBarCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.langHeader}>
          <Globe size={14} color={colors.primary} />
          <Text style={[styles.langTitle, { color: colors.text, fontSize: scaleFont(11) }]}>
            Language:
          </Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.langScroll}>
          {SUPPORTED_LANGUAGES.map((l) => (
            <TouchableOpacity
              key={l.code}
              style={[
                styles.langPill,
                selectedLanguage === l.code
                  ? { backgroundColor: colors.primary, borderColor: colors.primary }
                  : { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border },
              ]}
              onPress={() => handleLanguageSelect(l.code, l.label)}
              accessibilityLabel={`Select speech language ${l.label}`}
              accessibilityRole="button"
              accessibilityState={{ selected: selectedLanguage === l.code }}
            >
              <Text
                style={[
                  styles.langPillText,
                  {
                    color: selectedLanguage === l.code ? colors.onPrimary : colors.text,
                    fontWeight: selectedLanguage === l.code ? '700' : '500',
                    fontSize: scaleFont(11),
                  },
                ]}
              >
                {l.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* 3. Session Action Controls (Stop, Save, Copy, Clear) */}
      <View style={[styles.actionControlsBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <TouchableOpacity
          style={[
            styles.actionBtn,
            {
              backgroundColor: colors.surfaceContainerLow,
              borderColor: colors.border,
              opacity: isListening || isPaused ? 1 : 0.45,
            },
          ]}
          onPress={stopSession}
          disabled={!isListening && !isPaused}
          accessibilityLabel="Stop current listening session"
          accessibilityRole="button"
        >
          <StopCircle size={15} color={colors.sos} />
          <Text style={[styles.actionBtnText, { color: colors.sos, fontSize: scaleFont(11) }]}>
            {t('visionStopSpeaking')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}
          onPress={handleSave}
          accessibilityLabel={t('hearingSaveBtn')}
          accessibilityRole="button"
        >
          <Save size={15} color={colors.primary} />
          <Text style={[styles.actionBtnText, { color: colors.primary, fontSize: scaleFont(11) }]}>
            {t('hearingSaveBtn')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}
          onPress={handleCopy}
          accessibilityLabel={t('copy')}
          accessibilityRole="button"
        >
          <Copy size={15} color={colors.text} />
          <Text style={[styles.actionBtnText, { color: colors.text, fontSize: scaleFont(11) }]}>
            {t('copy')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}
          onPress={handleClear}
          accessibilityLabel={t('hearingClearAll')}
          accessibilityRole="button"
        >
          <Trash2 size={15} color={colors.textMuted} />
          <Text style={[styles.actionBtnText, { color: colors.textMuted, fontSize: scaleFont(11) }]}>
            {t('hearingClearAll')}
          </Text>
        </TouchableOpacity>
      </View>

      {/* 4. Live 360 Spatial Radar & Reactive Audio Spectrum Visualizer */}
      <View style={styles.radarSpectrumGrid}>
        {/* Radar Widget */}
        <View style={{ flex: 1 }}>
          <SoundRadar
            events={soundEvents}
            activeAlert={activeAlert}
            isListening={isListening}
            isSpeechActive={isSpeechActive}
            onSelectEvent={handleSelectRadarEvent}
          />
        </View>

        {/* Live Acoustic Spectrum */}
        <View style={[styles.spectrumCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.spectrumCardHeader}>
            <Text style={[styles.spectrumTitle, { color: colors.textSecondary, fontSize: scaleFont(11) }]}>
              VOICE FILTER
            </Text>
            <TouchableOpacity
              onPress={toggleAnc}
              style={[
                styles.ancBadge,
                { backgroundColor: ancEnabled ? colors.primaryFixed : colors.surfaceContainerLow },
              ]}
              accessibilityLabel={`Toggle noise filter. Currently ${ancEnabled ? 'ON' : 'OFF'}`}
              accessibilityRole="switch"
              accessibilityState={{ checked: ancEnabled }}
            >
              <CheckCircle2 size={11} color={ancEnabled ? colors.primary : colors.textMuted} />
              <Text
                style={[
                  styles.ancText,
                  { color: ancEnabled ? colors.onPrimaryFixed : colors.textMuted, fontSize: scaleFont(10) },
                ]}
              >
                {ancEnabled ? 'ANC ON' : 'ANC OFF'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.waveformBox, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}>
            <WaveformBar
              isActive={isListening}
              color={isSpeechActive ? '#22C55E' : colors.primary}
              barCount={12}
              height={42}
              level={isListening ? micLevel : 0}
            />
            <View style={styles.freqLabels}>
              <Text style={[styles.freqText, { color: colors.textMuted }]}>125Hz</Text>
              <Text style={[styles.freqText, { color: colors.primary, fontWeight: '700' }]}>300-3.4kHz</Text>
              <Text style={[styles.freqText, { color: colors.textMuted }]}>8kHz</Text>
            </View>
          </View>

          <Text style={[styles.spectrumLatency, { color: colors.textSecondary, fontSize: scaleFont(10) }]}>
            {isListening
              ? `${ambientDb} dB • ${isSpeechActive ? 'Voice Active' : 'Adaptive Floor'}`
              : 'Mic Standby • Tap Start'}
          </Text>
        </View>
      </View>

      {/* 5. Environmental Sound Detection Alerts (Live + Test Triggers) */}
      <View style={[styles.alertTriggerBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.alertHeaderRow}>
          <View style={styles.alertHeaderLeft}>
            <Bell size={16} color={colors.sos} />
            <Text style={[styles.alertBarTitle, { color: colors.text, fontSize: scaleFont(12) }]}>
              {t('hearingRadarTitle')}
            </Text>
          </View>
          <Text style={[styles.hapticHint, { color: colors.textMuted, fontSize: scaleFont(10) }]}>
            Tap to Test
          </Text>
        </View>

        <View style={styles.alertButtonsGrid}>
          {[
            { cat: 'door' as const, label: `🚪 ${t('soundDoor')}`, urgent: false },
            { cat: 'alarm' as const, label: `🔥 ${t('soundAlarm')}`, urgent: true },
            { cat: 'siren' as const, label: `🚨 ${t('soundSiren')}`, urgent: true },
            { cat: 'speech' as const, label: `🗣️ ${t('soundSpeech')}`, urgent: false },
            { cat: 'footsteps' as const, label: `👣 ${t('soundFootsteps')}`, urgent: false },
            { cat: 'car' as const, label: `🚗 ${t('soundCar')}`, urgent: false },
            { cat: 'animal' as const, label: `🐾 ${t('soundAnimal')}`, urgent: false },
            { cat: 'music' as const, label: `🎵 ${t('soundMusic')}`, urgent: false },
          ].map((btn) => (
            <TouchableOpacity
              key={btn.cat}
              style={[styles.alertTestPill, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border }]}
              onPress={() => triggerMockSoundEvent(btn.cat)}
              accessibilityLabel={`Test ${btn.label} sound alert`}
              accessibilityRole="button"
            >
              <Text style={[styles.alertTestText, { color: btn.urgent ? colors.sos : colors.text, fontSize: scaleFont(11) }]}>
                {btn.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {soundEvents.length > 0 && (
          <View style={[styles.detectedHistoryWrap, { borderTopColor: colors.border }]}>
            {soundEvents.slice(0, 4).map((ev) => (
              <TouchableOpacity
                key={ev.id}
                onPress={() => handleSelectRadarEvent(ev)}
                style={[styles.detectedChip, { backgroundColor: colors.surfaceContainer, borderColor: colors.border }]}
              >
                <Text style={[styles.detectedChipText, { color: colors.textSecondary, fontSize: scaleFont(10) }]}>
                  {getLocalizedSoundTitle(ev.category, ev.title, lang)} • {ev.db} dB ({ev.time})
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      {/* 6. Live Real-Time Transcription Stream Container */}
      <View style={styles.transcriptHeaderRow}>
        <View style={styles.transcriptTitleGroup}>
          <Volume2 size={18} color={colors.primary} />
          <Text style={[styles.transcriptHeading, { color: colors.text, fontSize: scaleFont(16) }]}>
            {t('hearingCaptionsTitle')}
          </Text>
        </View>
        <View style={styles.syncIndicator}>
          <View
            style={[
              styles.syncDot,
              {
                backgroundColor: isSpeechActive
                  ? '#22C55E'
                  : isListening
                  ? colors.primary
                  : colors.textMuted,
              },
            ]}
          />
          <Text style={[styles.syncText, { color: colors.textSecondary, fontSize: scaleFont(11) }]}>
            {isListening ? (liveInterimText ? 'Processing...' : 'Live VAD Sync') : 'Stream Idle'}
          </Text>
        </View>
      </View>

      {/* Live Interim Activity Pill while speaking or transcribing */}
      {(liveInterimText || recordingStatus === 'transcribing') && (
        <View
          style={[styles.interimCard, { backgroundColor: colors.surfaceContainer, borderColor: colors.primary }]}
          accessibilityLiveRegion="polite"
        >
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.interimText, { color: colors.primary, fontSize: getCaptionFontSize() * 0.88 }]}>
            {liveInterimText || 'Transcribing speech...'}
          </Text>
        </View>
      )}

      {/* Empty State when no speech transcripts */}
      {transcripts.length === 0 && !liveInterimText && (
        <View style={[styles.emptyContainer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Mic size={28} color={colors.primary} />
          <Text style={[styles.emptyTitle, { color: colors.text, fontSize: scaleFont(14) }]}>
            {isListening ? 'Listening for Speech...' : 'Microphone Ready'}
          </Text>
          <Text style={[styles.emptyDesc, { color: colors.textMuted, fontSize: scaleFont(12) }]}>
            {isListening
              ? 'Speak naturally — captions appear automatically when you pause (~0.6s), and environmental alarms update the radar.'
              : 'Tap "Start" above to begin live speech recognition, dB metering, and acoustic alerts.'}
          </Text>
        </View>
      )}

      {/* Real Transcripts Feed (newest at top for immediate reading without scrolling down) */}
      <View style={styles.transcriptList}>
        {[...transcripts].reverse().map((item) => (
          <View
            key={item.id}
            style={[
              styles.speakerCard,
              {
                backgroundColor: colors.surface,
                borderColor: item.role === 'patient' ? colors.primaryFixedDim : colors.border,
              },
            ]}
          >
            <View style={styles.speakerCardHeader}>
              <View style={styles.speakerProfile}>
                <View
                  style={[
                    styles.avatarInitials,
                    {
                      backgroundColor:
                        item.role === 'doctor'
                          ? colors.primaryContainer
                          : item.role === 'nurse'
                          ? colors.secondaryContainer
                          : colors.primary,
                    },
                  ]}
                >
                  <Text style={styles.avatarInitialsText}>{item.avatarInitials}</Text>
                </View>
                <View>
                  <Text style={[styles.speakerName, { color: colors.text, fontSize: scaleFont(13) }]}>
                    {item.speaker}
                  </Text>
                  <Text style={[styles.speakerRole, { color: colors.textMuted, fontSize: scaleFont(10) }]}>
                    {selectedLanguage.toUpperCase()} • Live Caption
                  </Text>
                </View>
              </View>

              <View style={styles.metaRight}>
                {item.confidence !== undefined && (
                  <View style={[styles.confBadge, { backgroundColor: colors.surfaceContainerLow }]}>
                    <Text style={[styles.confText, { color: colors.primary, fontSize: scaleFont(10) }]}>
                      {Math.round(item.confidence)}% Conf
                    </Text>
                  </View>
                )}
                <Text style={[styles.timestampText, { color: colors.textMuted, fontSize: scaleFont(11) }]}>
                  {item.timestamp}
                </Text>
              </View>
            </View>

            <Text
              style={[
                styles.captionBody,
                {
                  color: colors.text,
                  fontSize: getCaptionFontSize(),
                  lineHeight: getCaptionFontSize() * 1.45,
                },
              ]}
            >
              {item.text}
            </Text>
          </View>
        ))}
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
    gap: 12,
    paddingBottom: 32,
  },
  activeAlertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  activeAlertTitle: {
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  activeAlertBody: {
    fontWeight: '600',
    marginTop: 1,
  },
  dismissAlertBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  feedbackText: {
    fontWeight: '600',
    flex: 1,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  errorTitle: {
    fontWeight: '600',
  },
  retryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  telemetryCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  telemetryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  telemetryStatusGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    paddingRight: 8,
  },
  pulseBox: {
    width: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pingCircle: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    opacity: 0.3,
  },
  activeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusTitle: {
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  statusSub: {
    fontWeight: '500',
    marginTop: 1,
  },
  dbBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dbText: {
    fontWeight: '700',
  },
  ribbonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sizeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sizeLabel: {
    fontWeight: '600',
  },
  sizePill: {
    paddingHorizontal: 8,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  sizePillText: {
    fontSize: 10,
  },
  micToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 8,
  },
  micToggleText: {
    fontWeight: '700',
  },
  langBarCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  langHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 4,
  },
  langTitle: {
    fontWeight: '600',
  },
  langScroll: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  langPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  langPillText: {
    fontWeight: '600',
  },
  actionControlsBar: {
    flexDirection: 'row',
    gap: 8,
    padding: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 36,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionBtnText: {
    fontWeight: '600',
  },
  radarSpectrumGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  spectrumCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  spectrumCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  spectrumTitle: {
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  ancBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  ancText: {
    fontWeight: '700',
  },
  waveformBox: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 8,
    marginVertical: 4,
    alignItems: 'center',
  },
  freqLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    marginTop: 4,
  },
  freqText: {
    fontSize: 8,
  },
  spectrumLatency: {
    fontWeight: '500',
    textAlign: 'center',
  },
  alertTriggerBar: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  alertHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  alertHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  alertBarTitle: {
    fontWeight: '700',
  },
  hapticHint: {
    fontWeight: '500',
  },
  alertButtonsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  alertTestPill: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 38,
  },
  detectedHistoryWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  detectedChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  detectedChipText: {
    fontWeight: '600',
  },
  alertTestText: {
    fontWeight: '600',
  },
  transcriptHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    paddingHorizontal: 2,
  },
  transcriptTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  transcriptHeading: {
    fontWeight: '700',
  },
  syncIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  syncDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  syncText: {
    fontWeight: '600',
  },
  interimCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  interimText: {
    fontWeight: '600',
    fontStyle: 'italic',
    flex: 1,
  },
  emptyContainer: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontWeight: '700',
    marginTop: 4,
  },
  emptyDesc: {
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 280,
  },
  transcriptList: {
    gap: 10,
  },
  speakerCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  speakerCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  speakerProfile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  avatarInitials: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitialsText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 11,
  },
  speakerName: {
    fontWeight: '700',
  },
  speakerRole: {
    fontWeight: '500',
  },
  metaRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  confBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  confText: {
    fontWeight: '700',
  },
  timestampText: {
    fontWeight: '500',
  },
  captionBody: {
    fontWeight: '500',
  },
});
