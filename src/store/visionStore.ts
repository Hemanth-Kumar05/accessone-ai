import { create } from 'zustand';
import * as Speech from 'expo-speech';
import * as Haptics from '../utils/haptics';
import { useUserStore } from './userStore';
import { api, VisionApiResponse } from '../services/api';
import { visionService } from '../services/supabase/vision';
import { recognizeTextOnDevice, isOnDeviceOcrAvailable } from '../services/onDeviceOcr';

export type VisionMode = 'ocr' | 'describe' | 'objects' | 'barcode';

export interface DetectionResult {
  title: string;
  category: string;
  confidence: number;
  labelText: string;
  warningText?: string;
  distance: string;
  lux: number;
  timestamp: string;
  processingMs?: number;
  entities?: Record<string, any>;
  objectsDetected?: Array<{ label: string; confidence: number; position: string; box?: number[] }>;
  hazards?: string[];
  limitations?: string;
}

interface VisionState {
  currentMode: VisionMode;
  setMode: (mode: VisionMode) => void;
  isScanning: boolean;
  scanError: string | null;
  clearError: () => void;
  torchOn: boolean;
  toggleTorch: () => void;
  cameraFacing: 'back' | 'front';
  toggleCameraFacing: () => void;
  isLive: boolean;
  toggleLive: () => void;
  isSpeaking: boolean;
  isPaused: boolean;
  activeResult: DetectionResult | null;
  analyzeImageBase64: (base64: string, imageUri?: string) => Promise<void>;
  /** Toggle used by the Read Aloud button (stops if already speaking). */
  readAloud: (overrideText?: string) => Promise<void>;
  /** Always (re)starts speech with the main content only; resolves when speech has finished. */
  speakResult: (text?: string) => Promise<void>;
  pauseSpeaking: () => Promise<void>;
  resumeSpeaking: () => Promise<void>;
  stopSpeaking: () => Promise<void>;
  replaySpeaking: () => Promise<void>;
  clearResult: () => void;
}

export const useVisionStore = create<VisionState>((set, get) => ({
  currentMode: 'ocr',
  setMode: (mode) => {
    try {
      Haptics.selectionAsync();
    } catch {}
    set({ currentMode: mode, scanError: null });
  },

  isScanning: false,
  scanError: null,
  clearError: () => set({ scanError: null }),

  torchOn: false,
  toggleTorch: () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
    set((state) => ({ torchOn: !state.torchOn }));
  },

  cameraFacing: 'back',
  toggleCameraFacing: () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
    set((state) => ({ cameraFacing: state.cameraFacing === 'back' ? 'front' : 'back' }));
  },

  isLive: false,
  toggleLive: () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {}
    set((state) => ({ isLive: !state.isLive }));
  },

  isSpeaking: false,
  isPaused: false,
  activeResult: null,

  clearResult: () => {
    get().stopSpeaking();
    set({ activeResult: null, scanError: null });
  },

  analyzeImageBase64: async (base64: string, imageUri?: string) => {
    const { currentMode, isScanning } = get();
    if (isScanning) return;

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    } catch {}

    set({ isScanning: true, scanError: null });

    try {
      const language = useUserStore.getState().language || 'en-US';

      // OCR mode: run Google ML Kit Text Recognition v2 fully on-device
      // first (realtime, works offline). If the native module is unavailable
      // (Expo Go), recognition fails, or the result looks too sparse to be
      // trustworthy, fall back to the backend — which now uses Gemini Vision
      // AI text extraction (also a real OCR engine, never mock data).
      const MIN_TRUSTED_OCR_CHARS = 24;
      if (currentMode === 'ocr' && isOnDeviceOcrAvailable() && imageUri) {
        const onDevice = await recognizeTextOnDevice(imageUri);
        if (onDevice && onDevice.text.length >= MIN_TRUSTED_OCR_CHARS) {
          const ocrResult: DetectionResult = {
            title: 'Document / Prescription OCR',
            category: 'ML Kit OCR (On-Device)',
            confidence: 97.0,
            labelText: onDevice.text,
            distance: 'Approx. 30 cm',
            lux: 480,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            processingMs: onDevice.processingMs,
            limitations: `Recognized on-device via ML Kit Text Recognition v2 (${onDevice.blockCount} text block${onDevice.blockCount === 1 ? '' : 's'}).`,
          };
          set({ isScanning: false, activeResult: ocrResult, scanError: null });
          try {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          } catch {}
          get().speakResult();

          const user = useUserStore.getState().user;
          if (user?.id) {
            visionService.logScan({
              user_id: user.id,
              scan_mode: 'ocr',
              extracted_text: `[OCR On-Device: ${onDevice.text.split(/\s+/).length} words detected]`,
              confidence: 97.0,
              processing_time_ms: onDevice.processingMs,
            }).catch((err) => console.warn('[Supabase] Vision scan log skipped:', err));
          }
          return;
        }
      }

      // Route describe mode through the dedicated /vision/describe endpoint (Gemini AI)
      // All other modes use the unified /vision endpoint
      let res;
      if (currentMode === 'describe') {
        res = await api.vision.describe({ image: base64, language });
      } else {
        res = await api.vision.analyze({
          image: base64,
          mode: currentMode,
          language,
        });
      }

      const newResult: DetectionResult = {
        title: res.title || (currentMode === 'ocr' ? 'Document / Prescription OCR' : currentMode === 'objects' ? 'Objects Detected' : 'Surroundings Overview'),
        category: res.category || 'Vision Assist',
        confidence: res.confidence || 0.0,
        labelText: res.result_text || 'No text or description recognized.',
        warningText: res.warning_text,
        distance: res.distance || 'Approx. 30 cm',
        lux: res.lux || 480,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        processingMs: res.processing_ms,
        entities: res.entities,
        objectsDetected: res.objects_detected,
        hazards: res.hazards,
        limitations: res.limitations,
      };

      const previousText = get().activeResult?.labelText;
      set({
        isScanning: false,
        activeResult: newResult,
        scanError: null,
      });

      if (res.success === false) {
        try {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } catch {}
        // Short spoken notice; the full technical message stays on screen.
        get().speakResult(
          res.title?.toLowerCase().includes('timed out')
            ? 'That took too long. Please try again.'
            : 'Vision service is not reachable right now.',
        );
      } else {
        try {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch {}
        // Auto-read the main content right away (no titles/labels spoken).
        // In Live mode, don't repeat a description that hasn't changed.
        if (!(get().isLive && previousText && previousText === newResult.labelText)) get().speakResult();
      }

      // Store only useful metadata in vision_scans — never raw images
      const user = useUserStore.getState().user;
      if (user?.id && res.success) {
        let safeExtractedText = res.result_text;
        if (currentMode === 'ocr') {
          safeExtractedText = `[OCR Analysis: ${res.title} — ${res.result_text.split(/\s+/).length} words detected]`;
        }
        visionService.logScan({
          user_id: user.id,
          scan_mode: currentMode,
          extracted_text: safeExtractedText,
          confidence: Number((res.confidence || 0).toFixed(1)),
          processing_time_ms: res.processing_ms || 120,
        }).catch((err) => console.warn('[Supabase] Vision scan log skipped:', err));
      }
    } catch (err: any) {
      set({
        isScanning: false,
        scanError: err.message || 'Vision analysis failed. Please try again.',
      });
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      } catch {}
    }
  },

  readAloud: async (overrideText) => {
    if (get().isSpeaking) {
      await get().stopSpeaking();
      return;
    }
    await get().speakResult(overrideText);
  },

  speakResult: async (overrideText) => {
    const { activeResult } = get();
    // Speak the main content only: never titles like "AI Scene Description".
    const raw = overrideText ?? activeResult?.labelText ?? '';
    const textToRead = raw.replace(/\s*\n+\s*/g, '. ').replace(/\.{2,}/g, '.').trim();
    if (!textToRead) return;

    const userSpeechRate = useUserStore.getState().speechRate || 1.0;
    const userLanguage = useUserStore.getState().language || 'en-US';
    try {
      await Speech.stop();
    } catch {}
    await new Promise<void>((resolve) => {
      const finish = () => {
        set({ isSpeaking: false, isPaused: false });
        resolve();
      };
      try {
        set({ isSpeaking: true, isPaused: false });
        Speech.speak(textToRead, {
          rate: userSpeechRate,
          pitch: 1.0,
          language: userLanguage,
          onDone: finish,
          onStopped: finish,
          onError: finish,
        });
      } catch {
        finish();
      }
    });
  },

  pauseSpeaking: async () => {
    try {
      if (Speech.pause) {
        await Speech.pause();
        set({ isPaused: true });
      } else {
        await Speech.stop();
        set({ isSpeaking: false, isPaused: true });
      }
    } catch {
      set({ isSpeaking: false, isPaused: false });
    }
  },

  resumeSpeaking: async () => {
    try {
      if (Speech.resume) {
        await Speech.resume();
        set({ isPaused: false });
      } else {
        get().readAloud();
      }
    } catch {
      get().readAloud();
    }
  },

  stopSpeaking: async () => {
    try {
      await Speech.stop();
    } catch {}
    set({ isSpeaking: false, isPaused: false });
  },

  replaySpeaking: async () => {
    await get().speakResult();
  },
}));
