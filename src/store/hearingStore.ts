import { create } from 'zustand';
import * as Haptics from '../utils/haptics';
import * as Clipboard from 'expo-clipboard';
import {
  speechRecognitionService,
  RecognitionState,
  SpeechRecognitionEvent,
} from '../services/speechRecognitionService';
import { hearingService } from '../services/supabase/hearing';
import { activityService } from '../services/supabase/activity';
import { useUserStore } from './userStore';

export interface CaptionMessage {
  id: string;
  speaker: string;
  role: 'doctor' | 'nurse' | 'patient' | 'system';
  avatarInitials: string;
  text: string;
  timestamp: string;
  isFinal?: boolean;
  confidence?: number;
  isHighPriority?: boolean;
}

export interface SoundRadarEvent {
  id: string;
  title: string;
  category: 'door' | 'alarm' | 'siren' | 'speech' | 'footsteps' | 'car' | 'animal' | 'music' | 'medical';
  direction: string;
  angleDeg: number;
  db: number;
  time: string;
  confidence?: number;
}

interface HearingState {
  isListening: boolean;
  isPaused: boolean;
  recordingStatus: RecognitionState;
  sessionId: string | null;
  selectedLanguage: string;
  ambientDb: number;
  micLevel: number;
  isSpeechActive: boolean;
  ancEnabled: boolean;
  transcripts: CaptionMessage[];
  soundEvents: SoundRadarEvent[];
  activeAlert: string | null;
  selectedCaptionSize: 'md' | 'lg' | 'xl';
  errorMessage: string | null;
  liveInterimText: string | null;

  // Actions
  setCaptionSize: (size: 'md' | 'lg' | 'xl') => void;
  setLanguage: (lang: string) => void;
  toggleAnc: () => void;
  startListening: () => Promise<boolean>;
  pauseListening: () => Promise<void>;
  resumeListening: () => Promise<void>;
  stopSession: () => Promise<void>;
  toggleListening: () => Promise<void>;
  clearTranscripts: () => void;
  copyTranscript: () => Promise<boolean>;
  saveTranscript: () => Promise<{ copied: boolean; savedCloud: boolean }>;
  triggerMockSoundEvent: (category: SoundRadarEvent['category']) => void;
  addTranscript: (msg: CaptionMessage) => void;
  dismissAlert: () => void;
  cleanup: () => Promise<void>;
}

export const useHearingStore = create<HearingState>((set, get) => {
  // Listen to centralized speech recognition events
  speechRecognitionService.addListener((event: SpeechRecognitionEvent) => {
    // Ignore microphone sessions owned by other modules (e.g. Bridge voice input).
    if (speechRecognitionService.getOwner() !== 'hearing') return;

    switch (event.type) {
      case 'state_change':
        if (event.state) {
          set({
            recordingStatus: event.state,
            isListening: event.state === 'recording',
            isPaused: event.state === 'paused',
            ...(event.state === 'idle' || event.state === 'paused'
              ? { micLevel: 0, isSpeechActive: false }
              : {}),
          });
        }
        break;

      case 'telemetry':
        set((state) => ({
          ambientDb: event.decibels !== undefined ? event.decibels : state.ambientDb,
          micLevel: event.level !== undefined ? event.level : state.micLevel,
          isSpeechActive: event.isSpeaking !== undefined ? event.isSpeaking : state.isSpeechActive,
        }));
        break;

      case 'interim':
        set({ liveInterimText: event.interimText ?? null });
        break;

      case 'transcript':
        if (event.transcript && event.transcript.trim()) {
          const timestamp =
            event.timestamp ||
            new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const newMsg: CaptionMessage = {
            id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            speaker: 'Speaker',
            role: 'doctor',
            avatarInitials: 'SP',
            text: event.transcript.trim(),
            timestamp,
            isFinal: event.isFinal ?? true,
            confidence: event.confidence,
          };

          get().addTranscript(newMsg);
          set({ liveInterimText: null, errorMessage: null });

          try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          } catch {}
        }
        break;

      case 'sound_event':
        if (event.soundEvents && event.soundEvents.length > 0) {
          const radarEvents: SoundRadarEvent[] = event.soundEvents.map((se) => ({
            id: se.id || `se-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            title: se.title,
            category: se.category,
            direction: se.direction,
            angleDeg: se.angleDeg,
            db: se.db,
            time: se.time || 'Live',
            confidence: se.confidence,
          }));

          // Raise alert banner for all recognized environmental sound categories
          const primaryEvent = radarEvents[0];
          const isUrgent =
            primaryEvent?.category === 'alarm' ||
            primaryEvent?.category === 'siren' ||
            primaryEvent?.category === 'door' ||
            primaryEvent?.category === 'car';

          set((state) => ({
            soundEvents: [...radarEvents, ...state.soundEvents].slice(0, 12),
            activeAlert: primaryEvent ? `${primaryEvent.title} • ${primaryEvent.direction}` : state.activeAlert,
            ambientDb: event.decibels !== undefined ? event.decibels : state.ambientDb,
          }));

          if (isUrgent) {
            try {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            } catch {}
          }
        }
        break;

      case 'error':
        if (event.error) {
          set({ errorMessage: event.error, liveInterimText: null });
        }
        break;
    }
  });

  return {
    isListening: false,
    isPaused: false,
    recordingStatus: 'idle',
    sessionId: null,
    selectedLanguage: useUserStore.getState().language || 'en-US',
    ambientDb: 34,
    micLevel: 0,
    isSpeechActive: false,
    ancEnabled: true,
    transcripts: [],
    soundEvents: [],
    activeAlert: null,
    selectedCaptionSize: 'lg',
    errorMessage: null,
    liveInterimText: null,

    setCaptionSize: (size) => {
      try {
        Haptics.selectionAsync();
      } catch {}
      set({ selectedCaptionSize: size });
    },

    setLanguage: (lang) => {
      try {
        Haptics.selectionAsync();
      } catch {}
      speechRecognitionService.setLanguage(lang);
      set({ selectedLanguage: lang });
    },

    toggleAnc: () => {
      try {
        Haptics.selectionAsync();
      } catch {}
      set((s) => ({ ancEnabled: !s.ancEnabled }));
    },

    startListening: async () => {
      set({ errorMessage: null, liveInterimText: null });
      const user = useUserStore.getState().user;
      let sessionId = get().sessionId;

      if (user?.id && !sessionId) {
        try {
          const { data } = await hearingService.startSession(user.id, get().selectedLanguage);
          if (data?.id) {
            sessionId = data.id;
            set({ sessionId: data.id });
          }
        } catch (e: any) {
          console.warn('[HearingStore] Supabase session start error:', e.message);
        }
      }

      const started = await speechRecognitionService.startListening({
        owner: 'hearing',
        language: get().selectedLanguage,
        sessionId: sessionId || undefined,
        continuous: true,
        intervalMs: 3000,
      });

      if (started) {
        set({ isListening: true, isPaused: false, recordingStatus: 'recording' });
        try {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch {}
      }
      return started;
    },

    pauseListening: async () => {
      await speechRecognitionService.pauseListening();
      set({
        isListening: false,
        isPaused: true,
        recordingStatus: 'paused',
        micLevel: 0,
        isSpeechActive: false,
        liveInterimText: null,
      });
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } catch {}
    },

    resumeListening: async () => {
      await speechRecognitionService.resumeListening();
      set({ isListening: true, isPaused: false, recordingStatus: 'recording' });
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch {}
    },

    stopSession: async () => {
      const { sessionId, transcripts, isListening, isPaused } = get();
      if (!isListening && !isPaused && !sessionId) return;

      await speechRecognitionService.stopListening();

      if (sessionId) {
        try {
          await hearingService.endSession(sessionId);
        } catch (e: any) {
          console.warn('[HearingStore] End session error:', e.message);
        }
      }

      const user = useUserStore.getState().user;
      if (user?.id && (sessionId || transcripts.length > 0)) {
        try {
          await activityService.logActivity({
            user_id: user.id,
            activity_type: 'hearing',
            title: 'Hearing Assist Session Completed',
            description: `Session finalized with ${get().transcripts.length} transcript segment(s) captured.`,
            metadata: {
              sessionId,
              transcriptCount: get().transcripts.length,
              language: get().selectedLanguage,
              endedAt: new Date().toISOString(),
            },
          });
        } catch {}
      }

      set({
        isListening: false,
        isPaused: false,
        recordingStatus: 'idle',
        sessionId: null,
        micLevel: 0,
        isSpeechActive: false,
        liveInterimText: null,
      });

      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      } catch {}
    },

    toggleListening: async () => {
      const { isListening, isPaused } = get();
      if (isListening) {
        await get().pauseListening();
      } else if (isPaused) {
        await get().resumeListening();
      } else {
        await get().startListening();
      }
    },

    addTranscript: (msg) => {
      set((state) => ({
        transcripts: [...state.transcripts, msg],
      }));

      const sessionId = get().sessionId;
      if (sessionId) {
        hearingService
          .logTranscript({
            session_id: sessionId,
            transcript: msg.text,
            is_final: msg.isFinal ?? true,
          })
          .catch((err) => console.warn('[HearingStore] Transcript persistence error:', err.message));
      }
    },

    clearTranscripts: () => {
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch {}
      set({
        transcripts: [],
        soundEvents: [],
        activeAlert: null,
        liveInterimText: null,
        errorMessage: null,
      });
    },

    copyTranscript: async () => {
      const list = get().transcripts;
      if (list.length === 0) return false;

      const fullText = list
        .map((t) => `[${t.timestamp}] ${t.speaker}: ${t.text}`)
        .join('\n\n');

      try {
        await Clipboard.setStringAsync(fullText);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return true;
      } catch (e: any) {
        console.warn('[HearingStore] Copy failed:', e.message);
        return false;
      }
    },

    saveTranscript: async () => {
      const list = get().transcripts;
      if (list.length === 0) return { copied: false, savedCloud: false };

      const copied = await get().copyTranscript();
      let savedCloud = false;

      const user = useUserStore.getState().user;
      if (user?.id) {
        try {
          const { error } = await activityService.logActivity({
            user_id: user.id,
            activity_type: 'hearing',
            title: 'Transcript Saved to Records',
            description: `Saved ${list.length} transcript segment(s) (${get().selectedLanguage}).`,
            metadata: {
              savedAt: new Date().toISOString(),
              totalLines: list.length,
              language: get().selectedLanguage,
            },
          });
          savedCloud = !error;
        } catch {}
      }

      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch {}
      return { copied, savedCloud };
    },

    triggerMockSoundEvent: (category) => {
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      } catch {}
      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const presets: Record<SoundRadarEvent['category'], { title: string; direction: string; angleDeg: number; db: number }> = {
        door: { title: 'Door Knock Alert', direction: 'Corridor (280°)', angleDeg: 280, db: 64 },
        alarm: { title: 'Fire / Smoke Alarm (3.1 kHz)', direction: 'Overhead (0°)', angleDeg: 0, db: 86 },
        siren: { title: 'Emergency Siren (84 dB)', direction: 'Perimeter (45°)', angleDeg: 45, db: 84 },
        speech: { title: 'Someone is Speaking', direction: 'Front Field (0°)', angleDeg: 0, db: 60 },
        footsteps: { title: 'Someone is Walking', direction: 'Hallway (210°)', angleDeg: 210, db: 52 },
        car: { title: 'Car Sound (Engine / Horn)', direction: 'Roadside (65°)', angleDeg: 65, db: 74 },
        animal: { title: 'Animal Sound', direction: 'Exterior (315°)', angleDeg: 315, db: 66 },
        music: { title: 'Music is Playing', direction: 'Room Ambient (135°)', angleDeg: 135, db: 68 },
        medical: { title: 'Medical Chime', direction: 'Bedside (110°)', angleDeg: 110, db: 54 },
      };
      const cfg = presets[category] || presets.speech;
      const newEvent: SoundRadarEvent = {
        id: `s-${Date.now()}`,
        title: cfg.title,
        category,
        direction: cfg.direction,
        angleDeg: cfg.angleDeg,
        db: cfg.db,
        time: nowTime,
        confidence: 0.95,
      };
      set((state) => ({
        soundEvents: [newEvent, ...state.soundEvents].slice(0, 12),
        activeAlert: `${newEvent.title} • ${newEvent.direction}`,
        ambientDb: Math.max(state.ambientDb, cfg.db),
      }));
    },

    dismissAlert: () => set({ activeAlert: null }),

    cleanup: async () => {
      await speechRecognitionService.cleanup();
      set({
        isListening: false,
        isPaused: false,
        recordingStatus: 'idle',
        micLevel: 0,
        isSpeechActive: false,
        liveInterimText: null,
      });
    },
  };
});

useUserStore.subscribe((state, prevState) => {
  if (state.language && state.language !== prevState.language) {
    useHearingStore.getState().setLanguage(state.language);
  }
});
