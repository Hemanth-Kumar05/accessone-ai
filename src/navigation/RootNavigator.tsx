import React from 'react';
import { View, StyleSheet } from 'react-native';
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
  const { t } = useT();
  // Only the features relevant to the user's disabilities get a tab.
  const disabilities = useUserStore((s) => s.profile?.disabilities);
  const features = React.useMemo(() => featuresFor(disabilities), [disabilities]);

  return (
    <View style={[styles.rootContainer, { backgroundColor: colors.background }]}>
      {/* Top Persistent Header across all screens */}
      <PersistentHeader />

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
});
