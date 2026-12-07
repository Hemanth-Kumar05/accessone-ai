/**
 * Sign Kit state: Voice -> Sign, Text -> Sign and Sign -> Voice.
 * Gloss + avatar engine ported from https://github.com/mitarthpathak/yap-render.
 */
import { create } from 'zustand';
import * as Speech from 'expo-speech';
import * as Haptics from '../utils/haptics';
import { speechRecognitionService } from '../services/speechRecognitionService';
import { phraseListener, PhraseClip, ListenerPhase } from '../services/phraseListener';
import { translateToGloss, translateOffline, GlossMode } from '../signkit/translator';
import { api, SignKitRecognition } from '../services/api';
import { useUserStore } from './userStore';
import type { AvatarStatus, AvatarVariant, PlayRequest } from '../components/signkit/SignKitAvatar';

export type RecognitionMode = 'auto' | 'letters' | 'numbers';

// Frames arrive ~3–4 per second: commit when the same sign wins 3 of the last 4 frames.
const STABLE_WINDOW = 4;
const STABLE_VOTES = 3;
const MIN_CONFIDENCE = 0.45;
const MAX_LIVE_PHRASES = 6;

export type LivePhrase = {
  seq: number;
  status: 'processing' | 'signed' | 'no_speech' | 'error';
  text: string;
  tokens: string[];
  ms?: number;
};

interface SignKitState {
  // Shared avatar / gloss
  speechInput: string;
  glossTokens: string[];
  glossMode: GlossMode | null;
  activeTokenIndex: number;
  playRequest: PlayRequest | null;
  stopId: number;
  avatarStatus: AvatarStatus;
  avatarVariant: AvatarVariant;
  animationSpeed: number;
  aiGlossing: boolean;
  isTranslating: boolean;
  error: string | null;

  // Live speech (Voice → Sign)
  isListening: boolean;
  isTranscribing: boolean;
  livePhase: ListenerPhase;
  liveLevel: number;
  liveSpeaking: boolean;
  livePhrases: LivePhrase[];

  // Sign -> Voice
  recognitionMode: RecognitionMode;
  isRecognizing: boolean;
  lastRecognition: SignKitRecognition | null;
  signTranscript: string;
  recognizerMessage: string | null;
  /** 0..1 progress of the sign currently being held toward a commit. */
  holdProgress: number;
  framesPerSecond: number;

  setSpeechInput: (text: string) => void;
  setAvatarVariant: (v: AvatarVariant) => void;
  setAnimationSpeed: (speed: number) => void;
  toggleAiGlossing: () => void;
  setAvatarStatus: (s: AvatarStatus) => void;
  setActiveToken: (token: string | null) => void;
  startAnimations: (text?: string) => Promise<void>;
  playTokens: (tokens: string[], append?: boolean) => void;
  stopAnimations: () => void;
  clearAll: () => void;
  micOn: () => Promise<void>;
  micOff: () => Promise<void>;

  setRecognitionMode: (mode: RecognitionMode) => void;
  recognizeFrame: (base64: string) => Promise<void>;
  resetRecognition: () => void;
  addSpace: () => void;
  backspace: () => void;
  clearSignTranscript: () => void;
  speakSignTranscript: () => void;
  signTranscriptBack: () => Promise<void>;
}

let requestCounter = 0;
let history: (string | null)[] = [];
let lastCommitted: string | null = null;
// Voice → Sign ordering: phrases are transcribed in parallel but signed in spoken order.
let nextSeqToApply = 1;
const readyResults = new Map<number, { text: string; tokens: string[] } | null>();
let lastLevelPush = 0;
// Sign → Voice: newest result wins; older in-flight frames are ignored.
let frameCounter = 0;
let lastAppliedFrame = 0;
let inFlightFrames = 0;
let frameTimes: number[] = [];
let signNetFailStreak = 0;

export const useSignKitStore = create<SignKitState>((set, get) => {
  /** Plays finished phrases strictly in the order they were spoken. */
  const flushPhrases = () => {
    while (readyResults.has(nextSeqToApply)) {
      const result = readyResults.get(nextSeqToApply);
      readyResults.delete(nextSeqToApply);
      nextSeqToApply += 1;
      if (!result || !result.tokens.length) continue;
      const current = get().speechInput.trim();
      set((state) => ({
        speechInput: current ? `${current} ${result.text}` : result.text,
        playRequest: { id: ++requestCounter, tokens: result.tokens, append: true },
        glossTokens: [...state.glossTokens, ...result.tokens].slice(-60),
      }));
    }
  };

  const updatePhrase = (seq: number, patch: Partial<LivePhrase>) =>
    set((state) => ({ livePhrases: state.livePhrases.map((p) => (p.seq === seq ? { ...p, ...patch } : p)) }));

  const processPhrase = async (clip: PhraseClip) => {
    if (!clip.base64) {
      // Unreadable/empty clip: keep the order moving.
      readyResults.set(clip.seq, null);
      flushPhrases();
      return;
    }
    const started = Date.now();
    set((state) => ({
      isTranscribing: true,
      livePhrases: [...state.livePhrases, { seq: clip.seq, status: 'processing' as const, text: '', tokens: [] }].slice(-MAX_LIVE_PHRASES),
    }));
    const language = useUserStore.getState().language || 'en-US';
    const res = await api.bridge.voiceToSign({ audio: clip.base64, format: clip.format, language, aiGloss: get().aiGlossing });
    const ms = Date.now() - started;
    if (res.status === 'recognized' && res.transcript) {
      const online = !!(res.tokens && res.tokens.length);
      const tokens = online ? (res.tokens as string[]) : translateOffline(res.transcript).tokens;
      set({ glossMode: online ? 'online' : 'offline' });
      updatePhrase(clip.seq, { status: 'signed', text: res.transcript, tokens, ms });
      readyResults.set(clip.seq, { text: res.transcript, tokens });
    } else {
      updatePhrase(clip.seq, { status: res.status === 'error' ? 'error' : 'no_speech', text: res.message || '', ms });
      if (res.status === 'error') set({ error: res.message || 'Speech service error.' });
      readyResults.set(clip.seq, null);
    }
    flushPhrases();
    set((state) => ({ isTranscribing: state.livePhrases.some((p) => p.status === 'processing') }));
  };

  return {
    speechInput: '',
    glossTokens: [],
    glossMode: null,
    activeTokenIndex: -1,
    playRequest: null,
    stopId: 0,
    avatarStatus: 'loading',
    avatarVariant: 'teal',
    animationSpeed: 1,
    aiGlossing: true,
    isTranslating: false,
    error: null,

    isListening: false,
    isTranscribing: false,
    livePhase: 'idle',
    liveLevel: 0,
    liveSpeaking: false,
    livePhrases: [],

    recognitionMode: 'auto',
    isRecognizing: false,
    lastRecognition: null,
    signTranscript: '',
    recognizerMessage: null,
    holdProgress: 0,
    framesPerSecond: 0,

    setSpeechInput: (text) => set({ speechInput: text }),
    setAvatarVariant: (v) => {
      try {
        Haptics.selectionAsync();
      } catch {}
      set({ avatarVariant: v });
    },
    setAnimationSpeed: (speed) => set({ animationSpeed: Math.round(speed * 10) / 10 }),
    toggleAiGlossing: () => {
      try {
        Haptics.selectionAsync();
      } catch {}
      set({ aiGlossing: !get().aiGlossing });
    },
    setAvatarStatus: (s) => set({ avatarStatus: s }),
    // The player reports the token it is signing; advance a cursor through the full
    // gloss list so live (appended) phrases highlight the right word.
    setActiveToken: (token) => {
      if (!token) return set({ activeTokenIndex: -1 });
      const { glossTokens, activeTokenIndex } = get();
      const upper = token.toUpperCase();
      let next = glossTokens.findIndex((t, i) => i > activeTokenIndex && t.toUpperCase() === upper);
      if (next < 0) next = glossTokens.findIndex((t) => t.toUpperCase() === upper);
      set({ activeTokenIndex: next });
    },

    playTokens: (tokens, append = false) => {
      if (!tokens.length) return;
      set((state) => ({
        playRequest: { id: ++requestCounter, tokens, append },
        glossTokens: append ? [...state.glossTokens, ...tokens] : tokens,
        activeTokenIndex: -1,
      }));
    },

    /**
     * Translate text (default: the whole speech input) to ISL gloss and sign it.
     * When called with a live chunk while listening, the signs are appended.
     */
    startAnimations: async (text) => {
      const source = (text ?? get().speechInput).trim();
      if (!source) {
        set({ error: 'Type or speak something to sign first.' });
        return;
      }
      const append = text !== undefined && get().isListening;
      set({ isTranslating: true, error: null });
      try {
        const { tokens, mode } = await translateToGloss(source, get().aiGlossing);
        if (!tokens.length) {
          set({ isTranslating: false, error: 'Nothing in that text can be signed.' });
          return;
        }
        set({ glossMode: mode, isTranslating: false });
        if (append) {
          // Token indices from the player restart per request; keep the full list for display.
          set((state) => ({
            playRequest: { id: ++requestCounter, tokens, append: true },
            glossTokens: [...state.glossTokens, ...tokens],
          }));
        } else {
          get().playTokens(tokens, false);
        }
      } catch (e: any) {
        set({ isTranslating: false, error: e?.message || 'Translation failed.' });
      }
    },

    stopAnimations: () => set((s) => ({ stopId: s.stopId + 1, activeTokenIndex: -1 })),

    clearAll: () => {
      set((s) => ({
        speechInput: '',
        glossTokens: [],
        glossMode: null,
        activeTokenIndex: -1,
        error: null,
        livePhrases: [],
        stopId: s.stopId + 1,
      }));
    },

    micOn: async () => {
      if (get().isListening) return;
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } catch {}
      // Free the microphone if Hearing or the Bridge chat was using it.
      if (speechRecognitionService.getState() !== 'idle') await speechRecognitionService.cleanup();
      // Pre-warm cloud backend immediately while the user begins speaking.
      api.warmUp();
      nextSeqToApply = 1;
      readyResults.clear();
      set({ error: null, livePhrases: [], isListening: true, livePhase: 'listening' });
      const started = await phraseListener.start({
        onLevel: (level, speaking) => {
          const now = Date.now();
          // About 8 UI updates per second is plenty for the meter.
          if (now - lastLevelPush < 120 && speaking === get().liveSpeaking) return;
          lastLevelPush = now;
          set({ liveLevel: level, liveSpeaking: speaking });
        },
        onPhase: (phase) => set({ livePhase: phase }),
        onPhrase: (clip) => {
          processPhrase(clip);
        },
        onError: (message) => set({ error: message }),
      });
      if (!started) set({ isListening: false, livePhase: 'idle' });
    },

    micOff: async () => {
      if (!phraseListener.isRunning()) return;
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      } catch {}
      set({ isListening: false });
      // A phrase in progress is still transcribed and signed.
      await phraseListener.stop();
      set({ livePhase: 'idle', liveLevel: 0, liveSpeaking: false });
    },

    // ---------- Sign -> Voice ----------
    setRecognitionMode: (mode) => {
      get().resetRecognition();
      set({ recognitionMode: mode });
    },

    resetRecognition: () => {
      history = [];
      lastCommitted = null;
      frameTimes = [];
      signNetFailStreak = 0;
      set({ lastRecognition: null, recognizerMessage: null, holdProgress: 0, framesPerSecond: 0 });
    },

    recognizeFrame: async (base64) => {
      const id = ++frameCounter;
      inFlightFrames += 1;
      set({ isRecognizing: true });
      const res = await api.bridge.signToText({ image: base64, mode: get().recognitionMode });
      inFlightFrames -= 1;
      if (id < lastAppliedFrame) {
        set({ isRecognizing: inFlightFrames > 0 });
        return; // an older frame finished after a newer one
      }
      lastAppliedFrame = id;
      if (res.status === 'network_error') {
        signNetFailStreak += 1;
        set({
          isRecognizing: inFlightFrames > 0,
          ...(signNetFailStreak >= 2 ? { lastRecognition: res, recognizerMessage: res.message || null } : {}),
        });
        return;
      }
      signNetFailStreak = 0;
      const now = Date.now();
      frameTimes = [...frameTimes.filter((t) => now - t < 3000), now];
      const label = res.status === 'recognized' && res.confidence >= MIN_CONFIDENCE ? res.label : null;

      // Lowering the hand releases the lock so the same letter can be signed again (e.g. "L L").
      if (!res.hands) lastCommitted = null;
      history.push(label);
      if (history.length > STABLE_WINDOW) history.shift();

      let committed: string | null = null;
      let progress = 0;
      if (label && label !== lastCommitted) {
        const votes = history.filter((h) => h === label).length;
        progress = Math.min(1, votes / STABLE_VOTES);
        if (votes >= STABLE_VOTES) {
          committed = label;
          lastCommitted = label;
        }
      } else if (label && label === lastCommitted) {
        progress = 1;
      }

      set((state) => ({
        isRecognizing: inFlightFrames > 0,
        lastRecognition: res,
        recognizerMessage: res.message || null,
        holdProgress: progress,
        framesPerSecond: Math.round((frameTimes.length / 3) * 10) / 10,
        signTranscript: committed ? state.signTranscript + committed : state.signTranscript,
      }));
      if (committed) {
        try {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch {}
      }
    },

    addSpace: () => set((s) => ({ signTranscript: s.signTranscript.endsWith(' ') || !s.signTranscript ? s.signTranscript : `${s.signTranscript} ` })),
    backspace: () => set((s) => ({ signTranscript: s.signTranscript.slice(0, -1) })),
    clearSignTranscript: () => {
      lastCommitted = null;
      set({ signTranscript: '' });
    },
    speakSignTranscript: () => {
      const text = get().signTranscript.trim();
      if (!text) return;
      try {
        Speech.stop();
        Speech.speak(text, {
          rate: Math.max(0.5, Math.min(1.5, useUserStore.getState().speechRate || 1)),
          language: useUserStore.getState().language || 'en-US',
        });
      } catch {}
    },
    signTranscriptBack: async () => {
      const text = get().signTranscript.trim();
      if (!text) return;
      await get().startAnimations(text);
    },
  };
});
