/**
 * Floating pill tab bar: inactive tabs are white circles; the active tab expands
 * into a white pill with a filled dark icon circle, its label and a dot.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../theme/ThemeContext';

export const FloatingTabBar: React.FC<BottomTabBarProps> = ({ state, descriptors, navigation }) => {
  const { colors, scaleFont, isHighContrast } = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[styles.bar, { backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom, 10) }]}
      accessibilityRole="tablist"
    >
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const focused = state.index === index;
        const label = typeof options.tabBarLabel === 'string' ? options.tabBarLabel : options.title ?? route.name;

        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };
        const onLongPress = () => navigation.emit({ type: 'tabLongPress', target: route.key });

        const iconColor = focused ? colors.onPrimary : colors.textMuted;
        const icon = options.tabBarIcon?.({ focused, color: iconColor, size: 20 });

        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            onLongPress={onLongPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
            style={({ pressed }) => [
              focused ? styles.activePill : styles.circle,
              {
                backgroundColor: colors.surface,
                borderColor: isHighContrast ? colors.border : 'transparent',
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            {focused ? (
              <>
                <View style={[styles.activeIcon, { backgroundColor: colors.primary }]}>{icon}</View>
                <Text style={[styles.label, { color: colors.text, fontSize: scaleFont(12) }]} numberOfLines={1}>
                  {label}
                </Text>
                <View style={[styles.dot, { backgroundColor: colors.text }]} />
              </>
            ) : (
              icon
            )}
          </Pressable>
        );
      })}
    </View>
  );
};

const SIZE = 40;

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingTop: 8,
  },
  circle: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    shadowColor: '#14141E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  activePill: {
    flex: 1,
    minWidth: 0,
    height: SIZE + 6,
    borderRadius: (SIZE + 6) / 2,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 3,
    paddingRight: 10,
    gap: 6,
    borderWidth: 1,
    shadowColor: '#14141E',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 4,
  },
  activeIcon: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { flexShrink: 1, fontWeight: '600' },
  dot: { width: 4, height: 4, borderRadius: 2 },
});
