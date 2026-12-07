/**
 * AccessOne AI - Centralized Speech Recognition & Microphone Service
 * Manages microphone capture lifecycle, live acoustic metering, VAD phrase segmentation,
 * audio permissions, and backend speech-to-text + environmental sound event detection.
 */

import { Platform } from 'react-native';
import {
  requestRecordingPermissionsAsync,
  getRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio';
import AudioModule from 'expo-audio/build/AudioModule';
import type { AudioRecorder, RecordingOptions } from 'expo-audio';
import { readAsStringAsync, deleteAsync } from 'expo-file-system/legacy';
import { api, HearingTranscribeResponse, HearingSoundEvent } from './api';
import { phraseListener } from './phraseListener';

export type RecognitionState = 'idle' | 'recording' | 'paused' | 'transcribing' | 'error';

export interface SpeechRecognitionEvent {
  type: 'transcript' | 'sound_event' | 'telemetry' | 'state_change' | 'interim' | 'error';
  state?: RecognitionState;
  transcript?: string;
  isFinal?: boolean;
  confidence?: number;
  timestamp?: string;
  language?: string;
  soundEvents?: HearingSoundEvent[];
  decibels?: number;
  level?: number;
  isSpeaking?: boolean;
  interimText?: string | null;
  error?: string;
}

export type RecognitionOwner = 'hearing' | 'bridge' | 'signkit';

export interface StartListeningOptions {
  /** Which module owns the microphone session. Listeners use this to ignore other modules' audio. */
  owner?: RecognitionOwner;
  language?: string;
  sessionId?: string;
  continuous?: boolean;
  intervalMs?: number;
}

// Voice-optimised recording with metering enabled for live dB & VAD segmentation
const VOICE_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  isMeteringEnabled: true,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: {
    outputFormat: 'aac ',
    audioQuality: 64,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: { mimeType: 'audio/webm', bitsPerSecond: 32000 },
} as RecordingOptions;

const METER_POLL_MS = 100;
const END_SILENCE_MS = 650;    // pause duration that finalizes a phrase immediately
const MIN_SPEECH_MS = 220;     // ignore clicks/pops shorter than this
const MAX_PHRASE_MS = 5200;    // cut long monologues so captions appear live
const IDLE_RESET_MS = 7000;    // periodically reset silent buffer so files stay tiny
const SPEECH_MARGIN_DB = 10;   // dB above adaptive ambient noise floor
const ABS_MIN_SPEECH_DB = -52; // minimum dBFS threshold for speech/sound activity

class SpeechRecognitionService {
  private recorder: AudioRecorder | null = null;
  private state: RecognitionState = 'idle';
  private currentLanguage = 'en-US';
  private currentSessionId: string | null = null;
  private continuous = false;
  private intervalMs = 3000;

  // Live metering & VAD state
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  private cutting = false;
  private noiseFloor = -58;
  private speechStartedAt = 0;
  private speechMs = 0;
  private lastSpeechAt = 0;
  private meteringSeen = false;
  private inFlightUploads = 0;

  private listeners: Set<(event: SpeechRecognitionEvent) => void> = new Set();
  private webMediaRecorder: any = null;
  private webStream: any = null;
  private webAudioChunks: Blob[] = [];
  private webSliceTimer: any = null;
  private owner: RecognitionOwner | null = null;

  constructor() {
    this.configureAudioSession();
  }

  private async configureAudioSession(): Promise<void> {
    try {
      if (Platform.OS !== 'web') {
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
          shouldPlayInBackground: false,
          interruptionMode: 'doNotMix',
        });
      }
    } catch (e: any) {
      console.warn('[SpeechService] Error setting audio mode:', e.message);
    }
  }

  async checkPermissions(): Promise<{ granted: boolean; canAskAgain: boolean; status: string }> {
    try {
      if (Platform.OS === 'web') {
        if (!navigator?.mediaDevices?.getUserMedia) {
          return { granted: false, canAskAgain: false, status: 'unavailable' };
        }
        return { granted: true, canAskAgain: true, status: 'granted' };
      }

      const res = await getRecordingPermissionsAsync();
      return {
        granted: res.granted,
        canAskAgain: res.canAskAgain,
        status: res.status,
      };
    } catch (e: any) {
      console.warn('[SpeechService] checkPermissions error:', e.message);
      return { granted: false, canAskAgain: true, status: 'error' };
    }
  }

  async requestPermissions(): Promise<{ granted: boolean; status: string }> {
    try {
      if (Platform.OS === 'web') {
        if (!navigator?.mediaDevices?.getUserMedia) {
          return { granted: false, status: 'unavailable' };
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        return { granted: true, status: 'granted' };
      }

      const res = await requestRecordingPermissionsAsync();
      return {
        granted: res.granted,
        status: res.status,
      };
    } catch (e: any) {
      console.warn('[SpeechService] requestPermissions error:', e.message);
      return { granted: false, status: 'denied' };
    }
  }

  async isMicrophoneAvailable(): Promise<boolean> {
    if (Platform.OS === 'web') {
      return !!(navigator?.mediaDevices?.getUserMedia);
    }
    const perm = await this.checkPermissions();
    return perm.status !== 'unavailable';
  }

  getState(): RecognitionState {
    return this.state;
  }

  getOwner(): RecognitionOwner | null {
    return this.owner;
  }

  getLanguage(): string {
    return this.currentLanguage;
  }

  setLanguage(lang: string): void {
    this.currentLanguage = lang;
  }

  addListener(listener: (event: SpeechRecognitionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(event: SpeechRecognitionEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (e) {
        console.error('[SpeechService] Listener error:', e);
      }
    }
  }

  private setState(next: RecognitionState): void {
    if (this.state === next) return;
    this.state = next;
    this.notify({ type: 'state_change', state: next });
  }

  /**
   * Starts microphone capture and live speech recognition.
   */
  async startListening(options: StartListeningOptions = {}): Promise<boolean> {
    try {
      // 1. Permission check
      const perm = await this.checkPermissions();
      if (!perm.granted) {
        const req = await this.requestPermissions();
        if (!req.granted) {
          this.setState('error');
          this.notify({
            type: 'error',
            error: 'Microphone permission denied. Please grant microphone access in device settings.',
          });
          return false;
        }
      }

      // 2. Release any conflicting mic session (including SignKit's phraseListener)
      if (phraseListener.isRunning()) {
        await phraseListener.stop();
      }
      if (this.state !== 'idle') {
        await this.cleanup();
      }
      this.owner = options.owner || null;

      // 3. Configure audio settings
      await this.configureAudioSession();

      this.currentLanguage = options.language || this.currentLanguage;
      this.currentSessionId = options.sessionId || null;
      this.continuous = options.continuous ?? false;
      this.intervalMs = options.intervalMs || 3000;
      this.noiseFloor = -58;
      this.meteringSeen = false;
      this.cutting = false;

      // 4. Initialize and start recording
      if (Platform.OS === 'web') {
        await this.startWebRecording();
        this.setState('recording');
        if (this.continuous) {
          this.scheduleWebSlice();
        }
      } else {
        await this.startNativeRecording();
        this.setState('recording');
        if (this.continuous) {
          this.startMeterLoop();
        }
      }

      return true;
    } catch (e: any) {
      console.error('[SpeechService] startListening error:', e);
      this.setState('error');
      this.notify({
        type: 'error',
        error: `Failed to initialize microphone: ${e.message}`,
      });
      return false;
    }
  }

  private async startNativeRecording(): Promise<void> {
    if (this.recorder) {
      await this.stopNativeRecorder();
    }

    const recorder = new AudioModule.AudioRecorder(VOICE_OPTIONS) as AudioRecorder;
    await recorder.prepareToRecordAsync();
    recorder.record();
    this.recorder = recorder;
    this.speechStartedAt = 0;
    this.speechMs = 0;
    this.lastSpeechAt = 0;
  }

  private startMeterLoop(): void {
    this.stopMeterLoop();
    this.meterTimer = setInterval(() => this.meterTick(), METER_POLL_MS);
  }

  private stopMeterLoop(): void {
    if (this.meterTimer) {
      clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
  }

  private meterTick(): void {
    const recorder = this.recorder;
    if (!recorder || this.cutting || this.state !== 'recording') return;

    let status: any;
    try {
      status = recorder.getStatus();
    } catch {
      return;
    }

    const t = status?.durationMillis ?? 0;
    const hasLevel = typeof status?.metering === 'number' && Number.isFinite(status.metering);
    if (hasLevel) this.meteringSeen = true;

    if (!this.meteringSeen) {
      // Fallback for devices that don't expose metering: emit animated level & cut every 3s
      this.notify({
        type: 'telemetry',
        decibels: 42,
        level: 0.25,
        isSpeaking: t >= 1200,
      });
      if (t >= 3000) {
        this.cutNativeSlice(true);
      }
      return;
    }

    const dbfs = status.metering as number;
    // Adaptive noise floor: drops quickly when quiet, rises slowly with steady room hum
    if (dbfs < this.noiseFloor) {
      this.noiseFloor = this.noiseFloor * 0.72 + dbfs * 0.28;
    } else {
      this.noiseFloor = this.noiseFloor * 0.992 + dbfs * 0.008;
    }

    const threshold = Math.max(ABS_MIN_SPEECH_DB, this.noiseFloor + SPEECH_MARGIN_DB);
    const speaking = dbfs > threshold;
    const level = Math.max(0, Math.min(1, (dbfs + 60) / 52));
    // Map dBFS (-65..0) roughly to conversational SPL dB (30..100)
    const splDb = Math.round(Math.max(28, Math.min(104, dbfs + 96)));

    this.notify({
      type: 'telemetry',
      decibels: splDb,
      level,
      isSpeaking: speaking,
    });

    if (speaking) {
      if (!this.speechStartedAt) {
        this.speechStartedAt = t;
        this.notify({ type: 'interim', interimText: 'Hearing voice / sound...' });
      }
      this.speechMs += METER_POLL_MS;
      this.lastSpeechAt = t;
    }

    if (this.speechStartedAt) {
      const silentFor = t - this.lastSpeechAt;
      const phraseLen = t - this.speechStartedAt;
      if (silentFor >= END_SILENCE_MS || phraseLen >= MAX_PHRASE_MS) {
        const hadRealAudio = this.speechMs >= MIN_SPEECH_MS;
        this.cutNativeSlice(hadRealAudio);
      }
    } else if (t >= IDLE_RESET_MS) {
      // Drop silent buffer cleanly to prevent large files
      this.cutNativeSlice(false);
    }
  }

  private async cutNativeSlice(shouldTranscribe: boolean): Promise<void> {
    if (this.cutting) return;
    this.cutting = true;

    const previous = this.recorder;
    this.recorder = null;

    let uri: string | null = null;
    if (previous) {
      try {
        await previous.stop();
      } catch {}
      uri = previous.uri;
      try {
        (previous as any).release?.();
      } catch {}
    }

    // Immediately restart recorder before network upload so there is minimal audio gap
    try {
      if (this.state === 'recording') {
        await this.startNativeRecording();
      }
    } catch (e: any) {
      console.warn('[SpeechService] Recorder restart error:', e?.message);
    } finally {
      this.cutting = false;
    }

    if (shouldTranscribe && uri) {
      this.uploadNativeClip(uri, false);
    } else if (uri) {
      deleteAsync(uri, { idempotent: true }).catch(() => {});
    }
  }

  private async uploadNativeClip(uri: string, isFinal: boolean): Promise<HearingTranscribeResponse | null> {
    this.inFlightUploads += 1;
    if (!isFinal) {
      this.notify({ type: 'interim', interimText: 'Transcribing speech...' });
    }
    try {
      const base64 = await readAsStringAsync(uri, { encoding: 'base64' });
      deleteAsync(uri, { idempotent: true }).catch(() => {});

      if (!base64 || base64.length <= 200) {
        return null;
      }

      const res = await api.hearing.transcribe({
        audio: base64,
        format: 'm4a',
        language: this.currentLanguage,
        sessionId: this.currentSessionId || undefined,
        isFinal,
      });

      this.emitTranscribeResult(res, isFinal);
      return res;
    } catch (err: any) {
      console.warn('[SpeechService] Upload clip error:', err?.message);
      return null;
    } finally {
      this.inFlightUploads = Math.max(0, this.inFlightUploads - 1);
      if (this.inFlightUploads === 0 && !this.speechStartedAt) {
        this.notify({ type: 'interim', interimText: null });
      }
    }
  }

  private async startWebRecording(): Promise<void> {
    if (!this.webStream) {
      this.webStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }
    const stream = this.webStream;
    this.webAudioChunks = [];
    this.webMediaRecorder = new (window as any).MediaRecorder(stream);
    this.webMediaRecorder.ondataavailable = (e: any) => {
      if (e.data && e.data.size > 0) {
        this.webAudioChunks.push(e.data);
      }
    };
    this.webMediaRecorder.start();
  }

  private scheduleWebSlice(): void {
    this.clearWebSliceTimer();
    this.webSliceTimer = setTimeout(async () => {
      if (this.state !== 'recording') return;
      try {
        const audioBase64 = await this.extractWebAudioBase64();
        if (this.state === 'recording') {
          await this.startWebRecording();
        }
        if (audioBase64 && audioBase64.length > 80) {
          const res = await api.hearing.transcribe({
            audio: audioBase64,
            format: 'webm',
            language: this.currentLanguage,
            sessionId: this.currentSessionId || undefined,
            isFinal: false,
          });
          this.emitTranscribeResult(res, false);
        }
      } catch (err: any) {
        console.warn('[SpeechService] Web slice error:', err?.message);
      } finally {
        if (this.state === 'recording') {
          this.scheduleWebSlice();
        }
      }
    }, this.intervalMs);
  }

  async pauseListening(): Promise<void> {
    if (this.state !== 'recording') return;

    try {
      this.stopMeterLoop();
      this.clearWebSliceTimer();

      if (Platform.OS === 'web') {
        if (this.webMediaRecorder && this.webMediaRecorder.state === 'recording') {
          this.webMediaRecorder.pause();
        }
      } else if (this.recorder) {
        this.recorder.pause();
      }

      this.notify({ type: 'telemetry', level: 0, isSpeaking: false });
      this.notify({ type: 'interim', interimText: null });
      this.setState('paused');
    } catch (e: any) {
      console.warn('[SpeechService] pauseListening error:', e.message);
    }
  }

  async resumeListening(): Promise<void> {
    if (this.state !== 'paused') return;

    try {
      await this.configureAudioSession();

      if (Platform.OS === 'web') {
        if (this.webMediaRecorder && this.webMediaRecorder.state === 'paused') {
          this.webMediaRecorder.resume();
        } else {
          await this.startWebRecording();
        }
        this.setState('recording');
        if (this.continuous) {
          this.scheduleWebSlice();
        }
      } else {
        if (this.recorder) {
          this.recorder.record();
        } else {
          await this.startNativeRecording();
        }
        this.setState('recording');
        if (this.continuous) {
          this.startMeterLoop();
        }
      }
    } catch (e: any) {
      console.error('[SpeechService] resumeListening error:', e.message);
      this.setState('error');
    }
  }

  async stopListening(): Promise<HearingTranscribeResponse | null> {
    this.stopMeterLoop();
    this.clearWebSliceTimer();

    if (this.state === 'idle') return null;

    const hadSpeech = this.speechMs >= MIN_SPEECH_MS || !this.continuous;
    this.setState('transcribing');
    this.notify({ type: 'telemetry', level: 0, isSpeaking: false });

    let result: HearingTranscribeResponse | null = null;
    try {
      if (Platform.OS === 'web') {
        const audioBase64 = await this.extractWebAudioBase64();
        if (audioBase64 && audioBase64.length > 80 && hadSpeech) {
          result = await api.hearing.transcribe({
            audio: audioBase64,
            format: 'webm',
            language: this.currentLanguage,
            sessionId: this.currentSessionId || undefined,
            isFinal: true,
          });
          if (result) this.emitTranscribeResult(result, true);
        }
      } else {
        const rec = this.recorder;
        this.recorder = null;
        if (rec) {
          try {
            await rec.stop();
          } catch {}
          const uri = rec.uri;
          try {
            (rec as any).release?.();
          } catch {}

          if (uri && hadSpeech) {
            result = await this.uploadNativeClip(uri, true);
          } else if (uri) {
            deleteAsync(uri, { idempotent: true }).catch(() => {});
          }
        }
      }
    } catch (e: any) {
      console.error('[SpeechService] stopListening transcription error:', e);
      this.notify({
        type: 'error',
        error: `Transcription failed: ${e.message}`,
      });
    } finally {
      this.notify({ type: 'interim', interimText: null });
      this.setState('idle');
    }

    return result;
  }

  private emitTranscribeResult(res: HearingTranscribeResponse, isFinal: boolean): void {
    if (res.status === 'network_failure' && res.error) {
      this.notify({
        type: 'error',
        error: `Cannot reach transcription backend (${res.error}). Check Wi-Fi and backend server.`,
      });
      return;
    }

    this.notify({
      type: 'telemetry',
      decibels: res.decibels,
    });

    if (res.sound_events && res.sound_events.length > 0) {
      this.notify({
        type: 'sound_event',
        soundEvents: res.sound_events,
        decibels: res.decibels,
      });
    }

    if (res.transcript && res.transcript.trim()) {
      this.notify({
        type: 'transcript',
        transcript: res.transcript.trim(),
        isFinal: isFinal || res.is_final,
        confidence: res.confidence,
        timestamp: res.timestamp,
        language: res.language,
      });
    }
  }

  private async extractWebAudioBase64(): Promise<string | null> {
    if (!this.webMediaRecorder) return null;

    return await new Promise<string | null>((resolve) => {
      this.webMediaRecorder.onstop = () => {
        const audioBlob = new Blob(this.webAudioChunks, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          resolve(reader.result as string);
        };
        reader.readAsDataURL(audioBlob);
      };
      this.webMediaRecorder.stop();
    });
  }

  private async stopNativeRecorder(): Promise<void> {
    if (this.recorder) {
      const rec: any = this.recorder;
      this.recorder = null;
      try {
        if (rec.isRecording) await rec.stop();
      } catch {}
      try {
        rec.release?.();
      } catch {}
    }
  }

  private clearWebSliceTimer(): void {
    if (this.webSliceTimer) {
      clearTimeout(this.webSliceTimer);
      this.webSliceTimer = null;
    }
  }

  async cleanup(): Promise<void> {
    this.stopMeterLoop();
    this.clearWebSliceTimer();
    this.continuous = false;

    if (Platform.OS === 'web') {
      if (this.webMediaRecorder) {
        try {
          this.webMediaRecorder.stop();
        } catch {}
        this.webMediaRecorder = null;
      }
      if (this.webStream) {
        try {
          this.webStream.getTracks().forEach((t: any) => t.stop());
        } catch {}
        this.webStream = null;
      }
    } else {
      await this.stopNativeRecorder();
    }

    this.notify({ type: 'telemetry', level: 0, isSpeaking: false });
    this.notify({ type: 'interim', interimText: null });
    this.setState('idle');
  }
}

export const speechRecognitionService = new SpeechRecognitionService();
