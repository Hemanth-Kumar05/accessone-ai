import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Vibration, StyleSheet } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  LayoutGrid,
  Eye,
  Ear,
  MessageSquare,
  ShieldAlert,
  Settings,
} from 'lucide-react-native';

import { HomeScreen } from '../screens/HomeScreen';
import { VisionScreen } from '../screens/VisionScreen';
import { HearingScreen } from '../screens/HearingScreen';
import { BridgeScreen } from '../screens/BridgeScreen';
import { SafetyScreen } from '../screens/SafetyScreen';
import { ProfileScreen } from '../screens/ProfileScreen';

import { PersistentHeader } from '../components/PersistentHeader';
import { FloatingTabBar } from './FloatingTabBar';
import { useAppTheme } from '../theme/ThemeContext';
import { useUserStore } from '../store/userStore';
import { featuresFor } from '../constants/disabilities';
import { useT } from '../i18n/translations';
import * as Speech from 'expo-speech';
import { supabase } from '../services/supabase/client';

export type RootTabParamList = {
  Dashboard: undefined;
  Vision: undefined;
  Hearing: undefined;
  Bridge: undefined;
  Safety: undefined;
  Settings: undefined;
};

const Tab = createBottomTabNavigator<RootTabParamList>();

export const RootNavigator: React.FC = () => {
  const { colors } = useAppTheme();
  const userId = useUserStore((s) => s.user?.id);
  const [liveSosBanner, setLiveSosBanner] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`sos-alerts-${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'sos_events', filter: `user_id=eq.${userId}` },
        (payload: any) => {
          const row = payload?.new;
          if (!row || row.status !== 'dispatched') return;
          setLiveSosBanner({ lat: Number(row.latitude || 0), lng: Number(row.longitude || 0) });
          Vibration.vibrate([0, 300, 120, 300]);
          Speech.speak('Emergency SOS alert dispatched.');
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);
  const { t } = useT();
  // Only the features relevant to the user's disabilities get a tab.
  const disabilities = useUserStore((s) => s.profile?.disabilities);
  const features = React.useMemo(() => featuresFor(disabilities), [disabilities]);

  return (
    <View style={[styles.rootContainer, { backgroundColor: colors.background }]}>
      {/* Top Persistent Header across all screens */}
      <PersistentHeader />

      {liveSosBanner && (
        <View style={[styles.sosBanner, { backgroundColor: colors.sos }]} accessibilityLiveRegion="assertive">
          <Text style={styles.sosBannerText}>
            EMERGENCY SOS DISPATCHED (GPS: {liveSosBanner.lat}, {liveSosBanner.lng})
          </Text>
          <TouchableOpacity onPress={() => setLiveSosBanner(null)} style={styles.sosDismissBtn}>
            <Text style={styles.sosDismissText}>Dismiss</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 6-Tab floating pill navigation */}
      <Tab.Navigator
        tabBar={(props) => <FloatingTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.background },
        }}
      >
        <Tab.Screen
          name="Dashboard"
          component={HomeScreen}
          options={{
            tabBarLabel: t('tabDashboard'),
            tabBarAccessibilityLabel: 'Dashboard tab, navigate to main home screen',
            tabBarIcon: ({ color, focused }) => (
              <LayoutGrid size={22} color={color} strokeWidth={focused ? 2.5 : 2} />
            ),
          }}
        />

        {features.has('vision') && (
          <Tab.Screen
            name="Vision"
            component={VisionScreen}
            options={{
              tabBarLabel: t('tabVision'),
              tabBarAccessibilityLabel: 'Vision Assist tab, navigate to optical OCR and camera',
              tabBarIcon: ({ color, focused }) => (
                <Eye size={22} color={color} strokeWidth={focused ? 2.5 : 2} />
              ),
            }}
          />
        )}

        {features.has('hearing') && (
          <Tab.Screen
            name="Hearing"
            component={HearingScreen}
            options={{
              tabBarLabel: t('tabHearing'),
              tabBarAccessibilityLabel: 'Hearing Assist tab, navigate to live audio transcription and sound radar',
              tabBarIcon: ({ color, focused }) => (
                <Ear size={22} color={color} strokeWidth={focused ? 2.5 : 2} />
              ),
            }}
          />
        )}

        {features.has('bridge') && (
          <Tab.Screen
            name="Bridge"
            component={BridgeScreen}
            options={{
              tabBarLabel: t('tabBridge'),
              tabBarAccessibilityLabel: 'Bridge Communication tab, navigate to Sign Language Bridge',
              tabBarIcon: ({ color, focused }) => (
                <MessageSquare size={22} color={color} strokeWidth={focused ? 2.5 : 2} />
              ),
            }}
          />
        )}

        <Tab.Screen
          name="Safety"
          component={SafetyScreen}
          options={{
            tabBarLabel: t('tabSafety'),
            tabBarAccessibilityLabel: 'Safety Assist tab, manage trusted contacts and emergency SOS',
            tabBarIcon: ({ color, focused }) => (
              <ShieldAlert size={22} color={color} strokeWidth={focused ? 2.5 : 2} />
            ),
          }}
        />

        <Tab.Screen
          name="Settings"
          component={ProfileScreen}
          options={{
            tabBarLabel: t('tabSettings'),
            tabBarAccessibilityLabel: 'Settings tab, navigate to accessibility preferences and calibration',
            tabBarIcon: ({ color, focused }) => (
              <Settings size={22} color={color} strokeWidth={focused ? 2.5 : 2} />
            ),
          }}
        />
      </Tab.Navigator>
    </View>
  );
};

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
  },
  sosBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  sosBannerText: {
    flex: 1,
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12,
  },
  sosDismissBtn: {
    backgroundColor: 'rgba(0,0,0,0.25)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  sosDismissText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 12,
  },
});
