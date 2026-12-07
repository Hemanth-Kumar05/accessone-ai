import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated } from 'react-native';

interface WaveformBarProps {
  isActive: boolean;
  color: string;
  barCount?: number;
  height?: number;
  /** Optional normalized live audio input level (0..1). When provided, bars respond directly to real microphone volume. */
  level?: number;
}

export const WaveformBar: React.FC<WaveformBarProps> = ({
  isActive,
  color,
  barCount = 14,
  height = 36,
  level,
}) => {
  const anims = useRef<Animated.Value[]>(
    Array.from({ length: barCount }, () => new Animated.Value(0.18))
  ).current;

  const isMeterDriven = typeof level === 'number';

  // Live level-driven mode (real microphone metering)
  useEffect(() => {
    if (!isMeterDriven) return;

    const clamped = isActive ? Math.max(0.08, Math.min(1, level ?? 0)) : 0.12;
    const center = (barCount - 1) / 2;

    anims.forEach((anim, idx) => {
      // Bell curve weighting across frequency bands + subtle natural ripple
      const dist = Math.abs(idx - center) / Math.max(1, center);
      const bandWeight = 1.0 - dist * 0.42;
      const harmonic = 0.78 + ((idx * 37) % 5) * 0.08;
      const target = isActive
        ? Math.max(0.1, Math.min(1, clamped * bandWeight * harmonic + 0.06))
        : 0.12;

      Animated.timing(anim, {
        toValue: target,
        duration: 85,
        useNativeDriver: false,
      }).start();
    });
  }, [isMeterDriven, isActive, level, anims, barCount]);

  // Fallback synthetic idle/speaking pulse when no live level prop is passed
  useEffect(() => {
    if (isMeterDriven) return;

    if (!isActive) {
      anims.forEach((anim) => {
        Animated.timing(anim, {
          toValue: 0.2,
          duration: 300,
          useNativeDriver: false,
        }).start();
      });
      return;
    }

    const loops = anims.map((anim, idx) => {
      const minVal = 0.15 + (idx % 3) * 0.1;
      const maxVal = 0.5 + ((idx * 7) % 5) * 0.12;
      const duration = 280 + ((idx * 53) % 200);

      const animation = Animated.loop(
        Animated.sequence([
          Animated.timing(anim, {
            toValue: maxVal,
            duration,
            useNativeDriver: false,
          }),
          Animated.timing(anim, {
            toValue: minVal,
            duration,
            useNativeDriver: false,
          }),
        ])
      );
      animation.start();
      return animation;
    });

    return () => {
      loops.forEach((l) => l.stop());
    };
  }, [isMeterDriven, isActive, anims]);

  return (
    <View style={[styles.container, { height }]}>
      {anims.map((anim, i) => (
        <Animated.View
          key={i}
          style={[
            styles.bar,
            {
              backgroundColor: color,
              opacity: isActive ? 0.92 : 0.35,
              height: anim.interpolate({
                inputRange: [0, 1],
                outputRange: [4, height],
              }),
            },
          ]}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    paddingHorizontal: 4,
  },
  bar: {
    width: 3.5,
    borderRadius: 3,
    marginHorizontal: 1.5,
  },
});
