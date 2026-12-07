/**
 * Walking mode: continuous voice guidance for a blind pedestrian.
 *
 * Camera frames are analysed back-to-back (YOLO + Gemini on the backend).
 * Speech policy, tuned for walking:
 *   STOP    -> interrupts whatever is being said, strong vibration, repeated if it persists
 *   CAUTION -> spoken when it changes (or every few seconds while it persists)
 *   CLEAR   -> "Path clear" only after a danger has passed, plus a quiet reminder now and then
 * The screen stays awake while walking.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, Vibration } from 'react-native';
import { CameraView } from 'expo-camera';
import * as Speech from 'expo-speech';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Footprints, Square, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react-native';
import * as Haptics from '../../utils/haptics';
import { api, WalkGuidance } from '../../services/api';
import { useUserStore } from '../../store/userStore';
import { useAppTheme } from '../../theme/ThemeContext';
import { useT } from '../../i18n/translations';

const KEEP_AWAKE_TAG = 'walking-mode';
const LEVEL_STYLE = {
  clear: { bg: '#22A45D', label: 'PATH CLEAR', Icon: ShieldCheck },
  caution: { bg: '#E8A317', label: 'CAUTION', Icon: TriangleAlert },
  stop: { bg: '#E5484D', label: 'STOP', Icon: ShieldAlert },
} as const;

type Level = keyof typeof LEVEL_STYLE;

export const WalkingGuide: React.FC<{ active: boolean; sharedCameraRef?: React.RefObject<CameraView | null> }> = ({ active, sharedCameraRef }) => {
  const { colors, scaleFont } = useAppTheme();
  const { t } = useT();
  const cameraRef = useRef<CameraView>(null);
  const activeCameraRef = sharedCameraRef ?? cameraRef;
  const runningRef = useRef(false);
  const [walking, setWalking] = useState(false);
  const [guidance, setGuidance] = useState<WalkGuidance | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [offline, setOffline] = useState(false);
  const [pictureSize, setPictureSize] = useState<string | undefined>(undefined);

  // Speech bookkeeping
  const speakingLevel = useRef<Level | null>(null);
  const lastSpoken = useRef<{ text: string; at: number; level: Level }>({ text: '', at: 0, level: 'clear' });
  const lastLevel = useRef<Level>('clear');
  const clearStreak = useRef(0);
  const newestApplied = useRef(0);
  const frameId = useRef(0);
  const consecutiveFailures = useRef(0);

  const say = useCallback((text: string, level: Level, interrupt: boolean) => {
    const rate = Math.min(1.4, Math.max(1.0, (useUserStore.getState().speechRate || 1) * 1.1));
    if (interrupt) Speech.stop();
    speakingLevel.current = level;
    lastSpoken.current = { text, at: Date.now(), level };
    Speech.speak(text, {
      rate,
      language: useUserStore.getState().language || 'en-US',
      onDone: () => {
        speakingLevel.current = null;
      },
      onStopped: () => {
        speakingLevel.current = null;
      },
      onError: () => {
        speakingLevel.current = null;
      },
    });
  }, []);

  const applyGuidance = useCallback(
    (g: WalkGuidance) => {
      const level = g.level as Level;
      const now = Date.now();
      const since = now - lastSpoken.current.at;
      const sameText = g.say === lastSpoken.current.text;
      const busy = speakingLevel.current !== null;

      if (level === 'stop') {
        clearStreak.current = 0;
        // Repeat a persisting danger every 2.5 s; a new danger interrupts at once.
        if (!sameText || since > 2500) {
          say(g.say, 'stop', true);
          Vibration.vibrate([0, 400, 120, 400]);
          try {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          } catch {}
        }
      } else if (level === 'caution') {
        clearStreak.current = 0;
        const shouldSpeak = (!sameText && since > 1200) || since > 5000;
        // Never talk over a STOP warning; may replace a "path clear".
        if (shouldSpeak && speakingLevel.current !== 'stop') {
          say(g.say, 'caution', busy && speakingLevel.current === 'clear');
          Vibration.vibrate(150);
        }
      } else {
        clearStreak.current += 1;
        // Two clear frames in a row after a warning -> confirm; otherwise a gentle reminder every 15 s.
        const passedDanger = lastLevel.current !== 'clear' && clearStreak.current >= 2;
        if (!busy && (passedDanger || since > 15000)) say(t('visionWalkSpokenClear'), 'clear', false);
      }
      if (level !== 'clear' || clearStreak.current >= 2) lastLevel.current = level;
    },
    [say, t],
  );

  const onCameraReady = useCallback(async () => {
    try {
      const sizes: string[] = (await (cameraRef.current as any)?.getAvailablePictureSizesAsync?.()) || [];
      const parsed = sizes
        .map((size) => {
          const [w, h] = size.split('x').map(Number);
          return { size, w, h, short: Math.min(w, h) };
        })
        .filter((s) => s.w > 0 && s.h > 0)
        .sort((a, b) => a.w * a.h - b.w * b.h);
      const pick = parsed.find((s) => s.short >= 480) || parsed[parsed.length - 1];
      if (pick) setPictureSize(pick.size);
    } catch {}
  }, []);

  const analyse = useCallback(
    async (base64: string) => {
      const id = ++frameId.current;
      const started = Date.now();
      const res = await api.vision.walk(base64, useUserStore.getState().language || 'en-US');
      if (!runningRef.current || id < newestApplied.current) return; // stale frame
      newestApplied.current = id;
      if (!res) {
        consecutiveFailures.current += 1;
        if (consecutiveFailures.current >= 2) {
          setOffline(true);
          if (Date.now() - lastSpoken.current.at > 6000) {
            say('Guidance connection lost. Please stop and wait.', 'caution', false);
          }
        }
        return;
      }
      consecutiveFailures.current = 0;
      setOffline(false);
      setLatency(Date.now() - started);
      setGuidance(res);
      applyGuidance(res);
    },
    [applyGuidance, say],
  );

  // Sequential frame loop (1 in flight at a time) so cloud CPU isn't saturated.
  const loop = useCallback(async () => {
    while (runningRef.current) {
      try {
        const photo = (await activeCameraRef.current?.takePictureAsync({
          base64: true,
          quality: 0.4,
          skipProcessing: true,
          shutterSound: false,
        })) as { base64?: string } | undefined;
        if (!runningRef.current) break;
        if (photo?.base64) {
          await analyse(photo.base64);
        }
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
      if (runningRef.current) await new Promise((r) => setTimeout(r, 150));
    }
  }, [analyse]);

  const start = useCallback(async () => {
    runningRef.current = true;
    setWalking(true);
    setOffline(false);
    setGuidance(null);
    lastLevel.current = 'clear';
    clearStreak.current = 0;
    consecutiveFailures.current = 0;
    newestApplied.current = frameId.current;
    try {
      await activateKeepAwakeAsync(KEEP_AWAKE_TAG);
    } catch {}
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {}
    say('Walking mode on. Hold the phone at chest height, camera facing forward.', 'caution', true);
    await api.warmUp();
    if (runningRef.current) loop();
  }, [loop, say]);

  const stop = useCallback(
    (announce = true) => {
      if (!runningRef.current) return;
      runningRef.current = false;
      setWalking(false);
      try {
        deactivateKeepAwake(KEEP_AWAKE_TAG);
      } catch {}
      Speech.stop();
      if (announce) say('Walking mode off.', 'clear', false);
    },
    [say],
  );

  // Leaving the screen/mode always stops guidance.
  useEffect(() => {
    if (!active) stop(false);
  }, [active, stop]);
  useEffect(() => () => stop(false), [stop]);

  const level: Level = (guidance?.level as Level) || 'clear';
  const style = LEVEL_STYLE[level];
  const LevelIcon = style.Icon;
  const levelLabel =
    level === 'stop'
      ? t('visionWalkStopLevel')
      : level === 'caution'
      ? t('visionWalkCaution')
      : t('visionWalkClear');

  return (
    <View style={styles.wrap}>
      {sharedCameraRef ? (
        <>
          <View style={{ flexDirection: 'row' }}>
            <Text style={styles.tag}>
              {walking ? (offline ? `⚠ ${t('visionWalkOffline')}` : `● ${t('visionSubWalking').toUpperCase()}${latency ? ` · ${(latency / 1000).toFixed(1)}s` : ''}`) : t('ready').toUpperCase()}
            </Text>
          </View>
          {walking && guidance && (
            <View style={[styles.banner, { position: 'relative', left: 0, right: 0, bottom: 0, backgroundColor: style.bg }]} accessibilityLiveRegion="assertive">
              <LevelIcon size={28} color="#fff" />
              <View style={{ flex: 1 }}>
                <Text style={styles.bannerLabel}>{levelLabel}</Text>
                <Text style={[styles.bannerSay, { fontSize: scaleFont(20) }]}>{guidance.say}</Text>
              </View>
            </View>
          )}
        </>
      ) : (
        <View style={styles.cameraCard}>
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing="back"
            animateShutter={false}
            pictureSize={pictureSize}
            onCameraReady={onCameraReady}
          />
          {walking && guidance && (
            <View style={[styles.banner, { backgroundColor: style.bg }]} accessibilityLiveRegion="assertive">
              <LevelIcon size={28} color="#fff" />
              <View style={{ flex: 1 }}>
                <Text style={styles.bannerLabel}>{levelLabel}</Text>
                <Text style={[styles.bannerSay, { fontSize: scaleFont(20) }]}>{guidance.say}</Text>
              </View>
            </View>
          )}
          <View style={styles.topRow}>
            <Text style={styles.tag}>
              {walking ? (offline ? `⚠ ${t('visionWalkOffline')}` : `● ${t('visionSubWalking').toUpperCase()}${latency ? ` · ${(latency / 1000).toFixed(1)}s` : ''}`) : t('ready').toUpperCase()}
            </Text>
          </View>
        </View>
      )}

      <TouchableOpacity
        style={[styles.bigBtn, { backgroundColor: walking ? '#E5484D' : colors.primary }]}
        onPress={() => (walking ? stop() : start())}
        accessibilityRole="button"
        accessibilityLabel={walking ? t('visionWalkStop') : t('visionWalkStart')}
        accessibilityHint="Continuously warns you about obstacles ahead by voice and vibration"
      >
        {walking ? <Square size={22} color="#fff" /> : <Footprints size={22} color="#fff" />}
        <Text style={[styles.bigBtnText, { fontSize: scaleFont(18) }]}>
          {walking ? t('visionWalkStop') : t('visionWalkStart')}
        </Text>
      </TouchableOpacity>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, { color: colors.text, fontSize: scaleFont(15) }]}>How it works</Text>
        <Text style={[styles.tip, { color: colors.textSecondary, fontSize: scaleFont(13) }]}>
          • Hold the phone at chest height with the back camera facing forward.{'\n'}
          • <Text style={{ color: '#E5484D', fontWeight: '700' }}>STOP</Text> warnings interrupt speech and vibrate strongly.{'\n'}
          • Cautions tell you which way to step; “Path clear” confirms when a danger has passed.{'\n'}
          • Walk slowly; guidance updates about every 1–2 seconds.
        </Text>
        <Text style={[styles.disclaimer, { color: colors.textMuted, fontSize: scaleFont(12) }]}>
          Walking mode assists you but does not replace a white cane, guide dog or sighted guide.
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  cameraCard: { height: 360, borderRadius: 22, overflow: 'hidden', backgroundColor: '#0F172A' },
  banner: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    borderRadius: 18,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bannerLabel: { color: 'rgba(255,255,255,0.9)', fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  bannerSay: { color: '#fff', fontWeight: '700', marginTop: 2 },
  topRow: { position: 'absolute', top: 12, left: 12, right: 12, flexDirection: 'row' },
  tag: {
    color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    fontSize: 12,
    fontWeight: '700',
    overflow: 'hidden',
  },
  bigBtn: { minHeight: 64, borderRadius: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  bigBtnText: { color: '#fff', fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 22, padding: 16, gap: 8 },
  cardTitle: { fontWeight: '700' },
  tip: { lineHeight: 21 },
  disclaimer: { fontStyle: 'italic' },
});
