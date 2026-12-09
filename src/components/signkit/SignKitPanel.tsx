/**
 * Sign Kit panel for the Bridge screen: Voice → Sign, Text → Sign, Sign → Voice.
 * Layout follows the Sign Kit reference design (processed text, mic on/off/clear,
 * AI glossing toggle, speech input, start animations, avatar picker, speed slider),
 * stacked for a phone screen.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import Slider from '@react-native-community/slider';
import { useIsFocused } from '@react-navigation/native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Svg, { Circle } from 'react-native-svg';
import { Bot, Camera, Delete, Mic, MicOff, Play, Square, SwitchCamera, Trash2, Volume2 } from 'lucide-react-native';
import { SignKitAvatar, AvatarVariant } from './SignKitAvatar';
import { useSignKitStore, RecognitionMode } from '../../store/signKitStore';
import { useAppTheme } from '../../theme/ThemeContext';
import { useT, getSamplePhrases } from '../../i18n/translations';
import { api } from '../../services/api';

export type SignKitMode = 'voice-to-sign' | 'text-to-sign' | 'sign-to-voice';

// Palette follows the app theme: near-black primary actions, green for "on" states.
const BLUE = '#151517';
const GREEN = '#22A45D';
const START_GREEN = '#151517';
const VARIANTS: { id: AvatarVariant; label: string; color: string }[] = [
  { id: 'red', label: 'Coral', color: '#e8605c' },
  { id: 'teal', label: 'Teal', color: '#56c8c6' },
];

// ---------------- Shared avatar stage ----------------
const AvatarStage: React.FC<{ height: number }> = ({ height }) => {
  const playRequest = useSignKitStore((s) => s.playRequest);
  const stopId = useSignKitStore((s) => s.stopId);
  const speed = useSignKitStore((s) => s.animationSpeed);
  const variant = useSignKitStore((s) => s.avatarVariant);
  const setAvatarStatus = useSignKitStore((s) => s.setAvatarStatus);
  const setActiveToken = useSignKitStore((s) => s.setActiveToken);
  const onToken = useCallback((t: string | null) => setActiveToken(t), [setActiveToken]);
  return (
    <SignKitAvatar
      request={playRequest}
      stopId={stopId}
      speed={speed}
      variant={variant}
      height={height}
      onStatus={setAvatarStatus}
      onToken={onToken}
    />
  );
};

const AvatarSettings: React.FC = () => {
  const { colors, scaleFont } = useAppTheme();
  const { t } = useT();
  const variant = useSignKitStore((s) => s.avatarVariant);
  const setVariant = useSignKitStore((s) => s.setAvatarVariant);
  const speed = useSignKitStore((s) => s.animationSpeed);
  const setSpeed = useSignKitStore((s) => s.setAnimationSpeed);
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.cardTitle, { color: colors.text, fontSize: scaleFont(17) }]}>Select Avatar</Text>
      <View style={styles.avatarRow}>
        {VARIANTS.map((v) => {
          const selected = v.id === variant;
          return (
            <Pressable
              key={v.id}
              onPress={() => setVariant(v.id)}
              style={[styles.avatarCard, { borderColor: selected ? '#151517' : '#ECECF0', borderWidth: selected ? 2.5 : 1.5 }]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${v.label} avatar`}
            >
              <Bot size={52} color={v.color} strokeWidth={1.6} />
              <Text style={[styles.avatarLabel, { fontSize: scaleFont(12) }]}>{v.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.label, { color: colors.text, fontSize: scaleFont(15) }]}>{t('bridgeSpeedLabel')}: {speed.toFixed(1)}</Text>
      <Slider
        minimumValue={0.1}
        maximumValue={2}
        step={0.1}
        value={speed}
        onValueChange={setSpeed}
        minimumTrackTintColor="#6E72E0"
        maximumTrackTintColor="#d0d0d0"
        thumbTintColor="#6E72E0"
        accessibilityLabel="Animation speed"
      />
    </View>
  );
};

const ProcessedText: React.FC = () => {
  const { colors, scaleFont } = useAppTheme();
  const tokens = useSignKitStore((s) => s.glossTokens);
  const mode = useSignKitStore((s) => s.glossMode);
  const active = useSignKitStore((s) => s.activeTokenIndex);
  const isTranslating = useSignKitStore((s) => s.isTranslating);
  const avatarStatus = useSignKitStore((s) => s.avatarStatus);
  return (
    <View>
      <View style={styles.rowBetween}>
        <Text style={[styles.label, { color: colors.text, fontSize: scaleFont(17) }]}>Processed Text</Text>
        {mode && (
          <Text style={[styles.badge, { backgroundColor: mode === 'online' ? '#E6F6EC' : '#F2F2F5', color: mode === 'online' ? GREEN : '#55555F' }]}>
            {mode === 'online' ? 'AI GLOSS' : 'OFFLINE GLOSS'}
          </Text>
        )}
      </View>
      <View style={[styles.textArea, styles.glossBox, { borderColor: colors.border, backgroundColor: colors.surface }]} accessibilityLabel={`ISL gloss: ${tokens.join(' ')}`}>
        {isTranslating ? (
          <ActivityIndicator color={BLUE} />
        ) : tokens.length ? (
          tokens.map((t, i) => {
            const isActive = avatarStatus === 'signing' && i === active;
            return (
              <Text key={`${t}-${i}`} style={[styles.token, isActive && styles.tokenActive, { fontSize: scaleFont(14) }]}>
                {t.replace(/_/g, ' ')}
              </Text>
            );
          })
        ) : (
          <Text style={{ color: '#6c757d', fontSize: scaleFont(13) }}>ISL gloss appears here (e.g. HELLO DOCTOR I WATER NEED)</Text>
        )}
      </View>
    </View>
  );
};

const StartAnimationsButton: React.FC = () => {
  const { scaleFont } = useAppTheme();
  const { t } = useT();
  const startAnimations = useSignKitStore((s) => s.startAnimations);
  const stopAnimations = useSignKitStore((s) => s.stopAnimations);
  const avatarStatus = useSignKitStore((s) => s.avatarStatus);
  const isTranslating = useSignKitStore((s) => s.isTranslating);
  const signing = avatarStatus === 'signing';
  return (
    <TouchableOpacity
      style={[styles.bigBtn, { backgroundColor: signing ? '#dc3545' : START_GREEN }]}
      onPress={() => (signing ? stopAnimations() : startAnimations())}
      disabled={isTranslating}
      accessibilityRole="button"
      accessibilityLabel={signing ? t('visionStopSpeaking') : t('bridgeTranslateBtn')}
    >
      {signing ? <Square size={18} color="#fff" /> : <Play size={18} color="#fff" />}
      <Text style={[styles.bigBtnText, { fontSize: scaleFont(17) }]}>
        {signing ? t('visionStopSpeaking') : t('bridgeTranslateBtn')}
      </Text>
    </TouchableOpacity>
  );
};

const AiGlossingToggle: React.FC = () => {
  const { scaleFont } = useAppTheme();
  const aiGlossing = useSignKitStore((s) => s.aiGlossing);
  const toggle = useSignKitStore((s) => s.toggleAiGlossing);
  return (
    <TouchableOpacity
      style={[styles.bigBtn, { backgroundColor: aiGlossing ? GREEN : '#8B8B96' }]}
      onPress={toggle}
      accessibilityRole="switch"
      accessibilityState={{ checked: aiGlossing }}
      accessibilityLabel="AI glossing"
      accessibilityHint="When on, Gemini converts sentences to ISL grammar. When off, the offline rule engine is used."
    >
      <Text style={[styles.bigBtnText, { fontSize: scaleFont(17) }]}>AI Glossing: {aiGlossing ? 'ON' : 'OFF'}</Text>
    </TouchableOpacity>
  );
};

const ErrorLine: React.FC = () => {
  const error = useSignKitStore((s) => s.error);
  if (!error) return null;
  return <Text style={styles.error}>{error}</Text>;
};

// ---------------- Live listening (Voice → Sign) ----------------
const PHASE_TEXT: Record<string, string> = {
  idle: 'Mic is off. Tap Mic On and speak naturally.',
  listening: 'Listening… speak now',
  speech: 'Hearing you…',
  error: 'Microphone problem',
};

const LevelMeter: React.FC = () => {
  const level = useSignKitStore((s) => s.liveLevel);
  const speaking = useSignKitStore((s) => s.liveSpeaking);
  const bars = 18;
  return (
    <View style={styles.meter} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: bars }).map((_, i) => {
        const on = i / bars < level;
        return (
          <View
            key={i}
            style={[
              styles.meterBar,
              {
                height: 6 + Math.round(Math.sin((i / bars) * Math.PI) * 16),
                backgroundColor: on ? (speaking ? '#22A45D' : '#6E72E0') : '#E6E6EC',
              },
            ]}
          />
        );
      })}
    </View>
  );
};

const LiveListeningCard: React.FC = () => {
  const { colors, scaleFont } = useAppTheme();
  const { t } = useT();
  const isListening = useSignKitStore((s) => s.isListening);
  const isTranscribing = useSignKitStore((s) => s.isTranscribing);
  const phase = useSignKitStore((s) => s.livePhase);
  const phrases = useSignKitStore((s) => s.livePhrases);
  const micOn = useSignKitStore((s) => s.micOn);
  const isFocused = useIsFocused();
  const micOff = useSignKitStore((s) => s.micOff);
  const clearAll = useSignKitStore((s) => s.clearAll);
  useEffect(() => {
    if (!isFocused && isListening) micOff();
  }, [isFocused, isListening, micOff]);
  const pending = phrases.filter((p) => p.status === 'processing').length;
  const status = isListening
    ? pending
      ? `${t('bridgeListening')} · ${pending}`
      : t('bridgeListening')
    : isTranscribing
      ? 'Finishing the last phrase…'
      : t('bridgeVoiceHint');

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.rowBetween}>
        <Text style={[styles.label, { color: colors.text, fontSize: scaleFont(17), fontWeight: '600' }]}>
          {t('bridgeVoiceToSign')}
        </Text>
        {isListening && <View style={[styles.liveDot, { backgroundColor: phase === 'speech' ? '#22A45D' : '#E5484D' }]} />}
      </View>
      <Text style={[styles.hint, { color: colors.textSecondary, fontSize: scaleFont(13) }]} accessibilityLiveRegion="polite">
        {status}
      </Text>
      {isListening && <LevelMeter />}

      <View style={styles.micRow}>
        <TouchableOpacity
          style={[styles.micBtn, { backgroundColor: BLUE, opacity: isListening ? 0.45 : 1 }]}
          onPress={micOn}
          disabled={isListening}
          accessibilityRole="button"
          accessibilityLabel={t('bridgeStartMic')}
        >
          <Text style={[styles.micText, { fontSize: scaleFont(15) }]}>{t('bridgeStartMic')}</Text>
          <Mic size={20} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.micBtn, { backgroundColor: isListening ? '#E5484D' : BLUE, opacity: isListening ? 1 : 0.45 }]}
          onPress={micOff}
          disabled={!isListening}
          accessibilityRole="button"
          accessibilityLabel={t('bridgeStopMic')}
        >
          <Text style={[styles.micText, { fontSize: scaleFont(15) }]}>{t('bridgeStopMic')}</Text>
          <MicOff size={20} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.micBtn, { backgroundColor: BLUE }]} onPress={clearAll} accessibilityRole="button" accessibilityLabel={t('clear')}>
          <Text style={[styles.micText, { fontSize: scaleFont(15) }]}>{t('clear')}</Text>
          <Trash2 size={18} color="#fff" />
        </TouchableOpacity>
      </View>

      {phrases.length > 0 && (
        <View style={styles.feed} accessibilityLabel="Recognised phrases">
          {[...phrases].reverse().map((p) => (
            <View key={p.seq} style={[styles.feedRow, { borderColor: colors.border }]}>
              <View
                style={[
                  styles.feedDot,
                  { backgroundColor: p.status === 'signed' ? '#22A45D' : p.status === 'processing' ? '#6E72E0' : p.status === 'error' ? '#E5484D' : '#C9C9D2' },
                ]}
              />
              <View style={{ flex: 1 }}>
                {p.status === 'processing' ? (
                  <View style={styles.feedProcessing}>
                    <ActivityIndicator size="small" color="#6E72E0" />
                    <Text style={{ color: colors.textMuted, fontSize: scaleFont(13) }}>Translating phrase…</Text>
                  </View>
                ) : p.status === 'signed' ? (
                  <>
                    <Text style={{ color: colors.text, fontSize: scaleFont(15), fontWeight: '500' }}>“{p.text}”</Text>
                    <Text style={{ color: '#6E72E0', fontSize: scaleFont(12), fontWeight: '700', marginTop: 2 }}>
                      {p.tokens.map((t) => t.replace(/_/g, ' ')).join('  ·  ')}
                    </Text>
                  </>
                ) : (
                  <Text style={{ color: colors.textMuted, fontSize: scaleFont(13) }}>
                    {p.status === 'error' ? p.text || 'Could not reach the speech service.' : 'No clear words in that phrase.'}
                  </Text>
                )}
              </View>
              {typeof p.ms === 'number' && <Text style={{ color: colors.textMuted, fontSize: scaleFont(11) }}>{(p.ms / 1000).toFixed(1)}s</Text>}
            </View>
          ))}
        </View>
      )}
    </View>
  );
};

// ---------------- Voice / Text → Sign ----------------
const ToSignPanel: React.FC<{ withMic: boolean }> = ({ withMic }) => {
  const { colors, scaleFont } = useAppTheme();
  const { t, lang } = useT();
  const samplePhrases = getSamplePhrases(lang);
  const { height } = useWindowDimensions();
  const speechInput = useSignKitStore((s) => s.speechInput);
  const setSpeechInput = useSignKitStore((s) => s.setSpeechInput);
  const micOff = useSignKitStore((s) => s.micOff);
  const clearAll = useSignKitStore((s) => s.clearAll);
  const startAnimations = useSignKitStore((s) => s.startAnimations);

  // Leaving Voice → Sign must release the microphone.
  useEffect(() => () => {
    if (withMic) micOff();
  }, [withMic, micOff]);

  return (
    <View style={styles.gap}>
      <AvatarStage height={Math.round(Math.min(460, Math.max(320, height * 0.45)))} />
      {withMic && <LiveListeningCard />}
      <ProcessedText />

      <AiGlossingToggle />

      <TextInput
        style={[styles.textArea, styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.surface, fontSize: scaleFont(16) }]}
        multiline
        placeholder={withMic ? t('bridgeVoiceHint') : t('bridgeInputPlaceholder')}
        placeholderTextColor="#6c757d"
        value={speechInput}
        onChangeText={setSpeechInput}
        accessibilityLabel={withMic ? 'Speech input' : 'Text to sign'}
      />
      {!withMic && (
        <View style={styles.chips}>
          {samplePhrases.map((p) => (
            <TouchableOpacity
              key={p}
              style={[styles.chip, { borderColor: colors.border }]}
              onPress={() => {
                setSpeechInput(p);
                startAnimations(p);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Sign: ${p}`}
            >
              <Text style={{ color: colors.text, fontSize: scaleFont(12) }}>{p}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <ErrorLine />
      <StartAnimationsButton />
      {!withMic && (
        <TouchableOpacity style={[styles.linkBtn]} onPress={clearAll} accessibilityRole="button" accessibilityLabel={t('clear')}>
          <Trash2 size={14} color={BLUE} />
          <Text style={{ color: BLUE, fontSize: scaleFont(13) }}>{t('clear')}</Text>
        </TouchableOpacity>
      )}
      <AvatarSettings />
    </View>
  );
};

// ---------------- Sign → Voice ----------------
const RECOGNITION_MODES: { id: RecognitionMode; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'letters', label: 'Letters A–Z' },
  { id: 'numbers', label: 'Numbers 0–9' },
];

const SignToVoicePanel: React.FC<{ onSignBack: () => void }> = ({ onSignBack }) => {
  const { colors, scaleFont } = useAppTheme();
  const { t } = useT();
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [running, setRunning] = useState(false);
  const [layout, setLayout] = useState({ width: 1, height: 1 });
  const isFocused = useIsFocused();
  const cameraRef = useRef<CameraView>(null);
  const runningRef = useRef(false);
  useEffect(() => {
    if (!isFocused && running) {
      runningRef.current = false;
      setRunning(false);
    }
  }, [isFocused, running]);
  // Small capture size: frames upload and process ~5x faster than full-resolution photos.
  const [pictureSize, setPictureSize] = useState<string | undefined>(undefined);
  const holdProgress = useSignKitStore((s) => s.holdProgress);
  const fps = useSignKitStore((s) => s.framesPerSecond);

  const mode = useSignKitStore((s) => s.recognitionMode);
  const setMode = useSignKitStore((s) => s.setRecognitionMode);
  const recognizeFrame = useSignKitStore((s) => s.recognizeFrame);
  const last = useSignKitStore((s) => s.lastRecognition);
  const transcript = useSignKitStore((s) => s.signTranscript);
  const message = useSignKitStore((s) => s.recognizerMessage);
  const resetRecognition = useSignKitStore((s) => s.resetRecognition);
  const addSpace = useSignKitStore((s) => s.addSpace);
  const backspace = useSignKitStore((s) => s.backspace);
  const clearTranscript = useSignKitStore((s) => s.clearSignTranscript);
  const speak = useSignKitStore((s) => s.speakSignTranscript);
  const signBack = useSignKitStore((s) => s.signTranscriptBack);

  const onCameraReady = useCallback(async () => {
    try {
      const sizes: string[] = (await cameraRef.current?.getAvailablePictureSizesAsync?.()) || [];
      const parsed = sizes
        .map((size) => {
          const [w, h] = size.split('x').map(Number);
          return { size, w, h, short: Math.min(w, h) };
        })
        .filter((s) => s.w > 0 && s.h > 0)
        .sort((a, b) => a.w * a.h - b.w * b.h);
      // Smallest size whose short side is at least 360 px (hands stay detectable).
      const pick = parsed.find((s) => s.short >= 360) || parsed[parsed.length - 1];
      if (pick) setPictureSize(pick.size);
    } catch {}
  }, []);

  // Sequential capture loop (1 frame in flight at a time) so cloud CPU & uplink stay responsive.
  const loop = useCallback(async () => {
    while (runningRef.current) {
      try {
        const photo = await cameraRef.current?.takePictureAsync({
          base64: true,
          quality: 0.3,
          skipProcessing: true,
          shutterSound: false,
        });
        if (!runningRef.current) break;
        if (photo?.base64) {
          await recognizeFrame(photo.base64);
        }
      } catch (e: any) {
        console.warn('[SignKit] frame capture failed:', e?.message || e);
        await new Promise((r) => setTimeout(r, 400));
      }
      if (runningRef.current) await new Promise((r) => setTimeout(r, 120));
    }
  }, [recognizeFrame]);

  const toggleRunning = async () => {
    if (running) {
      runningRef.current = false;
      setRunning(false);
    } else {
      resetRecognition();
      runningRef.current = true;
      setRunning(true);
      await api.warmUp();
      if (runningRef.current) loop();
    }
  };

  useEffect(() => () => {
    runningRef.current = false;
  }, []);

  if (!permission) return <ActivityIndicator color={BLUE} />;
  if (!permission.granted) {
    return (
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, alignItems: 'center' }]}>
        <Camera size={36} color={colors.textMuted} />
        <Text style={[styles.label, { color: colors.text, fontSize: scaleFont(15), textAlign: 'center' }]}>
          Camera access is needed to read your ISL fingerspelling.
        </Text>
        <TouchableOpacity style={[styles.bigBtn, { backgroundColor: BLUE, alignSelf: 'stretch' }]} onPress={requestPermission} accessibilityRole="button">
          <Text style={[styles.bigBtnText, { fontSize: scaleFont(16) }]}>Allow Camera</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const mirror = facing === 'front';
  const live = last && running;
  return (
    <View style={styles.gap}>
      <View style={styles.cameraWrap} onLayout={(e) => setLayout(e.nativeEvent.layout)}>
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing={facing}
          animateShutter={false}
          pictureSize={pictureSize}
          onCameraReady={onCameraReady}
        />
        {/* Approximate landmark overlay (captured frame mapped onto the preview). */}
        {live && last!.landmarks.length > 0 && (
          <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
            {last!.landmarks.flatMap((hand, h) =>
              hand.map(([x, y], i) => (
                <Circle
                  key={`${h}-${i}`}
                  cx={(mirror ? 1 - x : x) * layout.width}
                  cy={y * layout.height}
                  r={i === 0 ? 5 : 3.5}
                  fill={last!.status === 'recognized' ? '#22c55e' : '#facc15'}
                />
              )),
            )}
          </Svg>
        )}
        <View style={styles.cameraTop}>
          <Text style={styles.cameraTag}>{running ? `● LIVE${fps ? ` · ${fps} fps` : ''}` : 'PAUSED'}</Text>
          <TouchableOpacity
            style={styles.flipBtn}
            onPress={() => setFacing((f) => (f === 'front' ? 'back' : 'front'))}
            accessibilityRole="button"
            accessibilityLabel="Switch camera"
          >
            <SwitchCamera size={20} color="#fff" />
          </TouchableOpacity>
        </View>
        {live && (
          <View style={styles.predictionPill}>
            <Text style={styles.predictionLetter}>{last!.label ?? '–'}</Text>
            <Text style={styles.predictionMeta}>
              {last!.label ? `${Math.round(last!.confidence * 100)}% match` : last!.status === 'no_hand' ? 'show your hand' : 'hold steady…'}
            </Text>
            {/* Fills up while a sign is held; full = letter added */}
            <View style={styles.holdTrack}>
              <View style={[styles.holdFill, { width: `${Math.round(holdProgress * 100)}%`, backgroundColor: holdProgress >= 1 ? '#22A45D' : '#B4B7F4' }]} />
            </View>
          </View>
        )}
      </View>

      <View style={styles.segment}>
        {RECOGNITION_MODES.map((m) => (
          <TouchableOpacity
            key={m.id}
            style={[styles.segmentBtn, m.id === mode && { backgroundColor: BLUE }]}
            onPress={() => setMode(m.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected: m.id === mode }}
          >
            <Text style={{ color: m.id === mode ? '#fff' : colors.text, fontWeight: '600', fontSize: scaleFont(13) }}>{m.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <TouchableOpacity
        style={[styles.bigBtn, { backgroundColor: running ? '#dc3545' : START_GREEN }]}
        onPress={toggleRunning}
        accessibilityRole="button"
        accessibilityLabel={running ? t('bridgePauseSign') : t('bridgeCaptureSign')}
      >
        {running ? <Square size={18} color="#fff" /> : <Camera size={18} color="#fff" />}
        <Text style={[styles.bigBtnText, { fontSize: scaleFont(17) }]}>
          {running ? t('bridgePauseSign') : t('bridgeCaptureSign')}
        </Text>
      </TouchableOpacity>
      {message ? <Text style={[styles.hint, { color: last?.status === 'network_error' ? '#dc3545' : colors.textMuted }]}>{message}</Text> : null}
      <Text style={[styles.hint, { color: colors.textMuted }]}>
        {t('bridgeSignHint')}
      </Text>

      <Text style={[styles.label, { color: colors.text, fontSize: scaleFont(17) }]}>{t('bridgeTranscriptTitle')}</Text>
      <View style={[styles.textArea, { borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center' }]}>
        <Text style={{ color: transcript ? colors.text : '#6c757d', fontSize: scaleFont(22), letterSpacing: 2 }} accessibilityLiveRegion="polite">
          {transcript || t('bridgeNoTranscript')}
        </Text>
      </View>
      <View style={styles.micRow}>
        <TouchableOpacity style={[styles.micBtn, { backgroundColor: BLUE }]} onPress={addSpace} accessibilityRole="button" accessibilityLabel={t('bridgeSpaceBtn')}>
          <Text style={[styles.micText, { fontSize: scaleFont(15) }]}>{t('bridgeSpaceBtn')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.micBtn, { backgroundColor: BLUE }]} onPress={backspace} accessibilityRole="button" accessibilityLabel="Delete last letter">
          <Delete size={20} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.micBtn, { backgroundColor: BLUE }]} onPress={clearTranscript} accessibilityRole="button" accessibilityLabel={t('clear')}>
          <Text style={[styles.micText, { fontSize: scaleFont(15) }]}>{t('clear')}</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        style={[styles.bigBtn, { backgroundColor: GREEN, opacity: transcript.trim() ? 1 : 0.5 }]}
        onPress={speak}
        disabled={!transcript.trim()}
        accessibilityRole="button"
        accessibilityLabel={t('bridgeSpeakBtn')}
      >
        <Volume2 size={18} color="#fff" />
        <Text style={[styles.bigBtnText, { fontSize: scaleFont(17) }]}>{t('bridgeSpeakBtn')}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.bigBtn, { backgroundColor: START_GREEN, opacity: transcript.trim() ? 1 : 0.5 }]}
        onPress={async () => {
          runningRef.current = false;
          setRunning(false);
          useSignKitStore.getState().setSpeechInput(transcript.trim());
          onSignBack();
          await signBack();
        }}
        disabled={!transcript.trim()}
        accessibilityRole="button"
        accessibilityLabel={t('bridgeResignBtn')}
      >
        <Play size={18} color="#fff" />
        <Text style={[styles.bigBtnText, { fontSize: scaleFont(17) }]}>{t('bridgeResignBtn')}</Text>
      </TouchableOpacity>
    </View>
  );
};

export const SignKitPanel: React.FC<{ mode: SignKitMode; onModeChange: (m: SignKitMode) => void }> = ({ mode, onModeChange }) => {
  if (mode === 'sign-to-voice') return <SignToVoicePanel onSignBack={() => onModeChange('text-to-sign')} />;
  return <ToSignPanel key={mode} withMic={mode === 'voice-to-sign'} />;
};

/** Compact avatar used inside the Two-Way Chat drawer. */
export const SignKitMiniPlayer: React.FC<{ text: string }> = ({ text }) => {
  const { scaleFont } = useAppTheme();
  const startAnimations = useSignKitStore((s) => s.startAnimations);
  const isTranslating = useSignKitStore((s) => s.isTranslating);
  return (
    <View style={styles.gap}>
      <AvatarStage height={300} />
      <ProcessedText />
      <TouchableOpacity
        style={[styles.bigBtn, { backgroundColor: START_GREEN }]}
        onPress={() => startAnimations(text)}
        disabled={isTranslating || !text.trim()}
        accessibilityRole="button"
        accessibilityLabel="Sign the latest message"
      >
        <Play size={18} color="#fff" />
        <Text style={[styles.bigBtnText, { fontSize: scaleFont(15) }]} numberOfLines={1}>
          Sign latest message
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  gap: { gap: 14 },
  card: { borderWidth: 1, borderRadius: 22, padding: 16, gap: 12 },
  cardTitle: { fontWeight: '600' },
  label: { fontWeight: '400' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  badge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  textArea: { borderWidth: 1, borderRadius: 18, minHeight: 96, padding: 14 },
  glossBox: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', alignContent: 'flex-start', gap: 6 },
  input: { textAlignVertical: 'top' },
  token: { backgroundColor: '#F2F2F5', color: '#151517', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, fontWeight: '600', overflow: 'hidden' },
  tokenActive: { backgroundColor: '#6E72E0', color: '#fff' },
  micRow: { flexDirection: 'row', gap: 8 },
  micBtn: { flex: 1, minHeight: 64, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8 },
  micText: { color: '#fff', fontWeight: '600' },
  bigBtn: { minHeight: 56, borderRadius: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16 },
  bigBtnText: { color: '#fff', fontWeight: '600' },
  hint: { fontSize: 12, lineHeight: 17 },
  error: { color: '#dc3545', fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, backgroundColor: '#FFFFFF', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, minHeight: 36, justifyContent: 'center' },
  linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', padding: 8 },
  avatarRow: { flexDirection: 'row', gap: 12 },
  avatarCard: { flex: 1, height: 120, borderRadius: 22, backgroundColor: '#F2F2F5', alignItems: 'center', justifyContent: 'center', gap: 4 },
  avatarLabel: { color: '#343a40', fontWeight: '600' },
  cameraWrap: { width: '100%', aspectRatio: 3 / 4, borderRadius: 22, overflow: 'hidden', backgroundColor: '#000' },
  cameraTop: { position: 'absolute', top: 10, left: 10, right: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cameraTag: { color: '#fff', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, fontSize: 12, fontWeight: '700', overflow: 'hidden' },
  flipBtn: { backgroundColor: 'rgba(0,0,0,0.55)', width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  predictionPill: { position: 'absolute', bottom: 12, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 14, paddingHorizontal: 18, paddingVertical: 6, alignItems: 'center' },
  predictionLetter: { color: '#fff', fontSize: 40, fontWeight: '800' },
  predictionMeta: { color: '#d1d5db', fontSize: 12 },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 26 },
  meterBar: { flex: 1, borderRadius: 3 },
  liveDot: { width: 10, height: 10, borderRadius: 5 },
  feed: { gap: 8 },
  feedRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderTopWidth: 1, paddingTop: 8 },
  feedDot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
  feedProcessing: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  holdTrack: { width: 90, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', marginTop: 6, overflow: 'hidden' },
  holdFill: { height: 5, borderRadius: 3 },
  segment: { flexDirection: 'row', borderRadius: 18, overflow: 'hidden', backgroundColor: '#FFFFFF', padding: 4, gap: 4 },
  segmentBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40, borderRadius: 14 },
});
