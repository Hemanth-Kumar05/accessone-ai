import React, { useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { useBridgeStore, BridgeMode } from '../store/bridgeStore';
import { SignKitPanel } from '../components/signkit/SignKitPanel';
import { useT, TranslationKey } from '../i18n/translations';
import { api } from '../services/api';

const MODE_TABS: Array<{ id: BridgeMode; titleKey: TranslationKey; subtitleKey: TranslationKey }> = [
  { id: 'voice-to-sign', titleKey: 'bridgeVoiceToSign', subtitleKey: 'homeToolBridgeSub' },
  { id: 'sign-to-voice', titleKey: 'bridgeSignToVoice', subtitleKey: 'bridgeSpeakBtn' },
  { id: 'text-to-sign', titleKey: 'bridgeTextToSign', subtitleKey: 'bridgeTranslateBtn' },
];

export const BridgeScreen: React.FC = () => {
  const { colors, scaleFont } = useAppTheme();
  const { t } = useT();
  const bridgeMode = useBridgeStore((s) => s.bridgeMode);
  const setBridgeMode = useBridgeStore((s) => s.setBridgeMode);

  useEffect(() => {
    api.warmUp();
  }, []);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Mode Switcher Ribbon: Voice → Sign, Sign → Voice, Text → Sign */}
        <View
          style={[
            styles.modeRibbonContainer,
            { backgroundColor: colors.surfaceContainerLow, borderColor: colors.border },
          ]}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.modeTabsScroll}
          >
            {MODE_TABS.map((tab) => {
              const isActive = bridgeMode === tab.id;
              const title = t(tab.titleKey);
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={[
                    styles.modeTabBtn,
                    {
                      backgroundColor: isActive ? colors.primary : colors.surface,
                      borderColor: isActive ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => setBridgeMode(tab.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                  accessibilityLabel={title}
                >
                  <Text
                    style={[
                      styles.modeTabTitle,
                      {
                        color: isActive ? colors.onPrimary : colors.text,
                        fontSize: scaleFont(12),
                      },
                    ]}
                  >
                    {title}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Sign Kit modes: Voice → Sign, Sign → Voice, Text → Sign */}
        <SignKitPanel mode={bridgeMode} onModeChange={setBridgeMode} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
  modeRibbonContainer: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 6,
  },
  modeTabsScroll: {
    flexDirection: 'row',
    gap: 8,
  },
  modeTabBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 96,
  },
  modeTabTitle: {
    fontWeight: '700',
  },
  modeTabSubtitle: {
    marginTop: 2,
    fontWeight: '500',
  },
});
