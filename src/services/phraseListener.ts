/**
 * Real-time phrase listener for Bridge Voice → Sign.
 *
 * Records continuously and uses the recorder's live level meter as a voice-activity
 * detector: a phrase ends when the speaker pauses (~0.7 s of silence after speech),
 * at which point the clip is handed off for transcription while the next phrase is
 * already being recorded. Phrases are delivered to the caller strictly in spoken order.
 *
 * Works in Expo Go (expo-audio + expo-file-system only).
 */
import { Platform } from 'react-native';
import { requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import AudioModule from 'expo-audio/build/AudioModule';
import type { AudioRecorder, RecordingOptions } from 'expo-audio';
import { readAsStringAsync, deleteAsync } from 'expo-file-system/legacy';

export type ListenerPhase = 'idle' | 'listening' | 'speech' | 'error';

export type PhraseClip = { seq: number; base64: string; durationMs: number; format: 'm4a' };

export interface PhraseListenerCallbacks {
  /** Live input level 0..1 and whether it currently counts as speech (~10×/s). */
  onLevel?: (level: number, speaking: boolean) => void;
  onPhase?: (phase: ListenerPhase) => void;
  /** A finished phrase clip, ready to transcribe. Called in spoken order. */
  onPhrase: (clip: PhraseClip) => void;
  onError?: (message: string) => void;
}

// Voice-optimised recording: small files upload fast and transcribe the same.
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

const POLL_MS = 90;
const END_SILENCE_MS = 700; // pause that ends a phrase
const MIN_SPEECH_MS = 250; // ignore clicks/coughs shorter than this
const MAX_PHRASE_MS = 7000; // force a cut during long monologues
const IDLE_RESET_MS = 8000; // drop silent audio so files stay small
const SPEECH_MARGIN_DB = 12; // above the adaptive noise floor
const ABS_MIN_SPEECH_DB = -50;

class PhraseListener {
  private recorder: AudioRecorder | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private cb: PhraseListenerCallbacks | null = null;
  private running = false;
  private seq = 0;
  private noiseFloor = -60;
  private speechStartedAt = 0; // recorder time (ms) when speech began, 0 = none
  private speechMs = 0;
  private lastSpeechAt = 0;
  private cutting = false;
  private phase: ListenerPhase = 'idle';
  /** Some devices don't report levels: then fall back to fixed 3 s slices. */
  private meteringSeen = false;

  isRunning() {
    return this.running;
  }

  async start(callbacks: PhraseListenerCallbacks): Promise<boolean> {
    if (this.running) return true;
    if (Platform.OS === 'web') {
      callbacks.onError?.('Live voice to sign needs the mobile app.');
      return false;
    }
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      callbacks.onError?.('Microphone permission denied. Allow microphone access in settings.');
      return false;
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: false, interruptionMode: 'doNotMix' });
    } catch {}
    this.cb = callbacks;
    this.running = true;
    this.noiseFloor = -60;
    this.meteringSeen = false;
    try {
      await this.beginRecorder();
    } catch (e: any) {
      this.running = false;
      callbacks.onError?.(`Microphone could not start: ${e?.message || e}`);
      this.setPhase('error');
      return false;
    }
    this.timer = setInterval(() => this.tick(), POLL_MS);
    this.setPhase('listening');
    return true;
  }

  /** Stops listening. A phrase in progress is still delivered. */
  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const hadSpeech = this.speechMs >= MIN_SPEECH_MS;
    await this.finishRecorder(hadSpeech);
    this.setPhase('idle');
    this.cb?.onLevel?.(0, false);
  }

  private setPhase(phase: ListenerPhase) {
    if (phase === this.phase) return;
    this.phase = phase;
    this.cb?.onPhase?.(phase);
  }

  private async beginRecorder() {
    const recorder = new AudioModule.AudioRecorder(VOICE_OPTIONS) as AudioRecorder;
    await recorder.prepareToRecordAsync();
    recorder.record();
    this.recorder = recorder;
    this.speechStartedAt = 0;
    this.speechMs = 0;
    this.lastSpeechAt = 0;
  }

  /** Stops a recorder and returns its file + duration (the mic is free afterwards). */
  private async stopRecorder(recorder: AudioRecorder): Promise<{ uri: string | null; durationMs: number }> {
    let durationMs = 0;
    try {
      durationMs = recorder.getStatus().durationMillis;
    } catch {}
    try {
      await recorder.stop();
    } catch {}
    const uri = recorder.uri;
    try {
      (recorder as any).release?.();
    } catch {}
    return { uri, durationMs };
  }

  /** Reads a finished clip, emits it (if wanted) and deletes the file. */
  /**
   * Reads a finished clip and emits it. Every numbered phrase is always reported
   * (with empty audio if it could not be read) so in-order playback never stalls.
   */
  private async emitClip(uri: string | null, durationMs: number, emit: boolean, seq: number) {
    if (emit) {
      let base64 = '';
      if (uri) {
        try {
          base64 = await readAsStringAsync(uri, { encoding: 'base64' });
        } catch (e: any) {
          this.cb?.onError?.(`Could not read recorded audio: ${e?.message || e}`);
        }
      }
      this.cb?.onPhrase({ seq, base64: base64.length > 200 ? base64 : '', durationMs, format: 'm4a' });
    }
    if (uri) deleteAsync(uri, { idempotent: true }).catch(() => {});
  }

  private async finishRecorder(emit: boolean) {
    const recorder = this.recorder;
    this.recorder = null;
    if (!recorder) return;
    const { uri, durationMs } = await this.stopRecorder(recorder);
    await this.emitClip(uri, durationMs, emit, emit ? ++this.seq : 0);
  }

  /**
   * Ends the current phrase at a pause and immediately records the next one.
   * Android allows only one active mic recording, so stop first (the gap falls
   * inside the pause), restart, then upload the finished clip in the background.
   */
  private async cut(emit: boolean) {
    if (this.cutting) return;
    this.cutting = true;
    const previous = this.recorder;
    this.recorder = null;
    const seq = emit ? ++this.seq : 0;
    const finished = previous ? await this.stopRecorder(previous) : { uri: null, durationMs: 0 };
    try {
      if (this.running) await this.beginRecorder();
    } catch (e: any) {
      this.cb?.onError?.(`Microphone restart failed: ${e?.message || e}`);
    }
    this.cutting = false;
    this.emitClip(finished.uri, finished.durationMs, emit, seq);
  }

  private tick() {
    const recorder = this.recorder;
    if (!recorder || this.cutting || !this.running) return;
    let status;
    try {
      status = recorder.getStatus();
    } catch {
      return;
    }
    const t = status.durationMillis;
    const hasLevel = typeof status.metering === 'number' && Number.isFinite(status.metering);
    if (hasLevel) this.meteringSeen = true;
    if (!this.meteringSeen) {
      // No level meter on this device: send fixed slices (the server skips silent ones).
      if (t >= 1500) this.setPhase('speech');
      if (t >= 3000) this.cut(true);
      return;
    }
    const db = hasLevel ? (status.metering as number) : -160;

    // Adaptive noise floor: falls quickly to quiet levels, rises slowly with background noise.
    if (db < this.noiseFloor) this.noiseFloor = this.noiseFloor * 0.7 + db * 0.3;
    else this.noiseFloor = this.noiseFloor * 0.995 + db * 0.005;
    const threshold = Math.max(ABS_MIN_SPEECH_DB, this.noiseFloor + SPEECH_MARGIN_DB);
    const speaking = db > threshold;

    const level = Math.max(0, Math.min(1, (db + 60) / 55));
    this.cb?.onLevel?.(level, speaking);

    if (speaking) {
      if (!this.speechStartedAt) this.speechStartedAt = t;
      this.speechMs += POLL_MS;
      this.lastSpeechAt = t;
      this.setPhase('speech');
    }

    if (this.speechStartedAt) {
      const silentFor = t - this.lastSpeechAt;
      const phraseLen = t - this.speechStartedAt;
      if (silentFor >= END_SILENCE_MS || phraseLen >= MAX_PHRASE_MS) {
        const real = this.speechMs >= MIN_SPEECH_MS;
        this.setPhase('listening');
        this.cut(real);
      }
    } else if (t >= IDLE_RESET_MS) {
      // Nothing said for a while: start a fresh file so the next phrase uploads small.
      this.cut(false);
    }
  }
}

export const phraseListener = new PhraseListener();
