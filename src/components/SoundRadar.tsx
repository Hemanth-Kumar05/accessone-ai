import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import {
  Bell,
  DoorOpen,
  Activity,
  User,
  Radio,
  Siren,
  MessageSquare,
  Footprints,
  Car,
  PawPrint,
  Headphones,
} from 'lucide-react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { SoundRadarEvent } from '../store/hearingStore';

interface SoundRadarProps {
  events: SoundRadarEvent[];
  activeAlert: string | null;
  isListening?: boolean;
  isSpeechActive?: boolean;
  onSelectEvent?: (ev: SoundRadarEvent) => void;
}

const DISC_SIZE = 140;
const BLIP_RADIUS = 48;

export const SoundRadar: React.FC<SoundRadarProps> = ({
  events,
  activeAlert,
  isListening = false,
  isSpeechActive = false,
  onSelectEvent,
}) => {
  const { colors, scaleFont } = useAppTheme();

  // Keep most recent up to 5 blips on the radar disc
  const visibleEvents = events.slice(0, 5);

  const getBlipStyle = (ev: SoundRadarEvent, index: number) => {
    const rad = (((ev.angleDeg ?? 0) + index * 10) - 90) * (Math.PI / 180);
    const r = ev.category === 'speech' ? BLIP_RADIUS * 0.72 : BLIP_RADIUS;
    const cx = DISC_SIZE / 2 + Math.cos(rad) * r;
    const cy = DISC_SIZE / 2 + Math.sin(rad) * r;
    return {
      left: cx - 18,
      top: cy - 16,
    };
  };

  const getCategoryMeta = (cat: SoundRadarEvent['category']) => {
    switch (cat) {
      case 'alarm':
        return { bg: colors.sos, short: 'Alarm', icon: <Bell size={11} color={colors.onSos} /> };
      case 'siren':
        return { bg: colors.sos, short: 'Siren', icon: <Siren size={11} color={colors.onSos} /> };
      case 'door':
        return { bg: '#D97706', short: 'Door', icon: <DoorOpen size={11} color="#FFFFFF" /> };
      case 'footsteps':
        return { bg: '#0284C7', short: 'Walk', icon: <Footprints size={11} color="#FFFFFF" /> };
      case 'car':
        return { bg: '#EA580C', short: 'Car', icon: <Car size={11} color="#FFFFFF" /> };
      case 'animal':
        return { bg: '#9333EA', short: 'Animal', icon: <PawPrint size={11} color="#FFFFFF" /> };
      case 'music':
        return { bg: '#0D9488', short: 'Music', icon: <Headphones size={11} color="#FFFFFF" /> };
      case 'medical':
        return { bg: colors.secondary, short: 'Med', icon: <Activity size={11} color={colors.surface} /> };
      case 'speech':
      default:
        return { bg: colors.primary, short: 'Voice', icon: <MessageSquare size={11} color={colors.onPrimary} /> };
    }
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderColor: activeAlert ? colors.sos : colors.border,
        },
      ]}
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel={`360 degree spatial acoustic radar. ${visibleEvents.length} sound events tracked. ${activeAlert ? `Active alert: ${activeAlert}` : ''}`}
    >
      <View style={styles.headerRow}>
        <View style={styles.titleWithIcon}>
          <Radio size={14} color={activeAlert ? colors.sos : colors.primary} />
          <Text style={[styles.title, { color: colors.textSecondary, fontSize: scaleFont(11) }]}>
            ACOUSTIC RADAR
          </Text>
        </View>
        <Text
          style={[
            styles.statusTag,
            {
              color: activeAlert ? colors.sos : isListening ? colors.primary : colors.textMuted,
              fontSize: scaleFont(10),
            },
          ]}
        >
          {activeAlert ? 'DETECTED' : isListening ? (isSpeechActive ? 'VOICE' : 'LIVE') : 'STANDBY'}
        </Text>
      </View>

      {/* Radar Disc View */}
      <View style={styles.discContainer}>
        <View style={[styles.ringOuter, { borderColor: isListening ? colors.primaryFixedDim : colors.border }]} />
        <View style={[styles.ringMiddle, { borderColor: colors.border }]} />
        <View
          style={[
            styles.ringInner,
            {
              backgroundColor: isSpeechActive ? colors.primaryFixed : colors.surfaceContainerLow,
            },
          ]}
        />

        <Text style={[styles.cardinalText, styles.cardinalN, { color: colors.textMuted }]}>N</Text>
        <Text style={[styles.cardinalText, styles.cardinalS, { color: colors.textMuted }]}>S</Text>
        <Text style={[styles.cardinalText, styles.cardinalW, { color: colors.textMuted }]}>W</Text>
        <Text style={[styles.cardinalText, styles.cardinalE, { color: colors.textMuted }]}>E</Text>

        {/* Center User Pin */}
        <View
          style={[
            styles.centerUserPin,
            { backgroundColor: isSpeechActive ? colors.primary : isListening ? colors.secondary : colors.textMuted },
          ]}
        >
          <User size={12} color="#FFFFFF" />
        </View>

        {/* Live Detected Sound Events */}
        {visibleEvents.map((ev, index) => {
          const meta = getCategoryMeta(ev.category);
          const pos = getBlipStyle(ev, index);
          return (
            <TouchableOpacity
              key={ev.id}
              style={[styles.blipItem, pos]}
              onPress={() => onSelectEvent?.(ev)}
              accessibilityLabel={`${ev.title}, ${ev.direction}, ${ev.db} decibels`}
              accessibilityRole="button"
              activeOpacity={0.8}
            >
              <View style={[styles.blipIconCircle, { backgroundColor: meta.bg }]}>{meta.icon}</View>
              <Text style={[styles.blipLabel, { backgroundColor: colors.surface, color: meta.bg }]} numberOfLines={1}>
                {meta.short} {ev.db}dB
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Footer dynamic status */}
      <View style={styles.footerRow}>
        <View
          style={[
            styles.liveDot,
            {
              backgroundColor: activeAlert
                ? colors.sos
                : isListening
                ? colors.primary
                : colors.textMuted,
            },
          ]}
        />
        <Text style={[styles.footerText, { color: colors.textSecondary, fontSize: scaleFont(11) }]} numberOfLines={1}>
          {visibleEvents.length > 0
            ? `${events.length} Sound${events.length === 1 ? '' : 's'} Tracked`
            : isListening
            ? 'Scanning 360° Audio...'
            : 'No Alerts Tracked'}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  headerRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    rowGap: 2,
    columnGap: 6,
    marginBottom: 6,
  },
  titleWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  title: {
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  statusTag: {
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  discContainer: {
    width: DISC_SIZE,
    height: DISC_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginVertical: 4,
  },
  ringOuter: {
    position: 'absolute',
    width: 136,
    height: 136,
    borderRadius: 68,
    borderWidth: 1,
    borderStyle: 'dashed',
    opacity: 0.7,
  },
  ringMiddle: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    borderWidth: 1,
    opacity: 0.5,
  },
  ringInner: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  cardinalText: {
    position: 'absolute',
    fontSize: 9,
    fontWeight: '700',
  },
  cardinalN: { top: 2 },
  cardinalS: { bottom: 2 },
  cardinalW: { left: 4 },
  cardinalE: { right: 4 },
  centerUserPin: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  blipItem: {
    position: 'absolute',
    width: 36,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  blipIconCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 2,
    elevation: 3,
  },
  blipLabel: {
    fontSize: 8,
    fontWeight: '700',
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: 4,
    marginTop: 2,
    overflow: 'hidden',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  footerText: {
    fontWeight: '500',
  },
});
