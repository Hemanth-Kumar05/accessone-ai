export interface ColorTheme {
  isDark: boolean;
  background: string;
  surface: string;
  surfaceContainer: string;
  surfaceContainerLow: string;
  surfaceContainerHigh: string;
  border: string;
  primary: string;
  primaryContainer: string;
  primaryFixed: string;
  primaryFixedDim: string;
  onPrimary: string;
  onPrimaryFixed: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  sos: string;
  sosContainer: string;
  onSos: string;
  secondary: string;
  secondaryContainer: string;
  onSecondaryContainer: string;
  warning: string;
  warningContainer: string;
  accent: string;
  cardShadow: string;
  success: string;
  successContainer: string;
}

// Soft neutral "fintech" look: light grey canvas, white rounded cards,
// near-black primary actions and a lavender accent for highlights and charts.
export const lightColors: ColorTheme = {
  isDark: false,
  background: '#F2F2F5',
  surface: '#FFFFFF',
  surfaceContainer: '#F5F5F8',
  surfaceContainerLow: '#F7F7F9',
  surfaceContainerHigh: '#EAEAEE',
  border: '#ECECF0',
  primary: '#151517', // Near-black (active tabs, primary buttons)
  primaryContainer: '#6E72E0', // Lavender accent surface (white content on top)
  primaryFixed: '#EEEFFD',
  primaryFixedDim: '#B4B7F4',
  onPrimary: '#FFFFFF',
  onPrimaryFixed: '#2E318F',
  text: '#151517',
  textSecondary: '#55555F',
  textMuted: '#8B8B96',
  sos: '#E5484D', // Emergency Red
  sosContainer: '#FDECEC',
  onSos: '#FFFFFF',
  secondary: '#5B5B66',
  secondaryContainer: '#E9E9F7',
  onSecondaryContainer: '#1F1F24',
  warning: '#D97706',
  warningContainer: '#FEF3C7',
  accent: '#6E72E0',
  cardShadow: 'rgba(20, 20, 30, 0.05)',
  success: '#22A45D',
  successContainer: '#E6F6EC',
};

export const highContrastColors: ColorTheme = {
  isDark: true,
  background: '#000000',
  surface: '#121212',
  surfaceContainer: '#1E1E1E',
  surfaceContainerLow: '#181818',
  surfaceContainerHigh: '#2A2A2A',
  border: '#404040',
  primary: '#1ABC9C', // Bright high contrast teal/cyan
  primaryContainer: '#16A085',
  primaryFixed: '#003B2F',
  primaryFixedDim: '#1ABC9C',
  onPrimary: '#000000',
  onPrimaryFixed: '#FFFFFF',
  text: '#FFFFFF', // Pure White
  textSecondary: '#E2E8F0',
  textMuted: '#CBD5E1',
  sos: '#FF3B30',
  sosContainer: '#450A0A',
  onSos: '#FFFFFF',
  secondary: '#94A3B8',
  secondaryContainer: '#1E293B',
  onSecondaryContainer: '#F1F5F9',
  warning: '#FBBF24',
  warningContainer: '#451A03',
  accent: '#1ABC9C',
  cardShadow: 'rgba(255, 255, 255, 0.1)',
  success: '#4ADE80',
  successContainer: '#052E16',
};
