import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { enableScreens } from 'react-native-screens';

import { ThemeProvider, useAppTheme } from './src/theme/ThemeContext';
import { RootNavigator } from './src/navigation/RootNavigator';
import { AuthScreen } from './src/screens/AuthScreen';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import { useUserStore } from './src/store/userStore';
import { AppLogo } from './src/components/AppLogo';
import { useT } from './src/i18n/translations';
import { api } from './src/services/api';

enableScreens(true);

const Splash: React.FC<{ message: string }> = ({ message }) => {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.splash, { backgroundColor: colors.background }]} accessibilityLiveRegion="polite">
      <AppLogo size={82} borderRadius={24} style={styles.logo} />
      <Text style={[styles.title, { color: colors.text }]}>AccessOne AI</Text>
      <ActivityIndicator color={colors.primary} />
      <Text style={{ color: colors.textMuted }}>{message}</Text>
    </View>
  );
};

/**
 * Access gate: no guest mode.
 *   not signed in            -> AuthScreen
 *   signed in, no onboarding -> OnboardingScreen (disability, guardian, NGO, signed terms)
 *   fully onboarded          -> app, showing only the features for the user's disabilities
 */
const AppContent: React.FC = () => {
  const { isHighContrast } = useAppTheme();
  const { t } = useT();
  const initializeAuth = useUserStore((s) => s.initializeAuth);
  const isAuthReady = useUserStore((s) => s.isAuthReady);
  const isAuthenticated = useUserStore((s) => s.isAuthenticated);
  const profile = useUserStore((s) => s.profile);

  useEffect(() => {
    initializeAuth();
    // Pre-warm the cloud backend and keep it awake while the app is open.
    api.warmUp();
    const keepAlive = setInterval(() => {
      api.warmUp(true);
    }, 4 * 60 * 1000);
    return () => clearInterval(keepAlive);
  }, [initializeAuth]);

  let content: React.ReactNode;
  if (!isAuthReady) content = <Splash message={t('splashChecking')} />;
  else if (!isAuthenticated) content = <AuthScreen />;
  else if (!profile) content = <Splash message={t('splashLoading')} />;
  else if (!profile.onboarding_completed) content = <OnboardingScreen />;
  else
    content = (
      <NavigationContainer>
        <RootNavigator />
      </NavigationContainer>
    );

  return (
    <>
      <StatusBar style={isHighContrast ? 'light' : 'dark'} />
      {content}
    </>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppContent />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  logo: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 22, fontWeight: '700' },
});
