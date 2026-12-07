import { create } from 'zustand';
import * as Haptics from '../utils/haptics';

export type BridgeMode = 'voice-to-sign' | 'sign-to-voice' | 'text-to-sign';

interface BridgeState {
  bridgeMode: BridgeMode;
  setBridgeMode: (mode: BridgeMode) => void;
}

export const useBridgeStore = create<BridgeState>((set) => ({
  bridgeMode: 'voice-to-sign',

  setBridgeMode: (mode) => {
    try {
      Haptics.selectionAsync();
    } catch {}
    set({ bridgeMode: mode });
  },
}));
