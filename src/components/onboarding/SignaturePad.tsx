/**
 * Finger-drawn signature pad. Produces a compact standalone SVG string that is
 * stored as the signed consent record.
 */
import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Eraser } from 'lucide-react-native';
import { useAppTheme } from '../../theme/ThemeContext';

type Point = [number, number];

interface Props {
  onChange: (svg: string | null) => void;
  /** Called when drawing starts/ends so a parent ScrollView can lock scrolling. */
  onDrawingChange?: (drawing: boolean) => void;
  height?: number;
}

const toPath = (stroke: Point[]) =>
  stroke.length === 1
    ? `M${stroke[0][0]} ${stroke[0][1]}l0.1 0`
    : stroke.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');

export const SignaturePad: React.FC<Props> = ({ onChange, onDrawingChange, height = 180 }) => {
  const { colors, scaleFont } = useAppTheme();
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const strokesRef = useRef<Point[][]>([]);
  const current = useRef<Point[]>([]);
  const [live, setLive] = useState<Point[]>([]);
  const size = useRef({ width: 300, height });

  const emit = (all: Point[][]) => {
    const points = all.reduce((n, s) => n + s.length, 0);
    if (points < 8) {
      onChange(null); // too little ink to count as a signature
      return;
    }
    const { width, height: h } = size.current;
    const d = all.map(toPath).join('');
    onChange(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(width)} ${Math.round(h)}">` +
        `<path d="${d}" fill="none" stroke="#111" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    );
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          onDrawingChange?.(true);
          const { locationX, locationY } = e.nativeEvent;
          current.current = [[Math.round(locationX), Math.round(locationY)]];
          setLive(current.current);
        },
        onPanResponderMove: (e) => {
          const { locationX, locationY } = e.nativeEvent;
          const last = current.current[current.current.length - 1];
          const x = Math.round(locationX);
          const y = Math.round(locationY);
          // Skip sub-pixel jitter to keep the stored SVG small.
          if (last && Math.abs(last[0] - x) + Math.abs(last[1] - y) < 2) return;
          current.current = [...current.current, [x, y]];
          setLive(current.current);
        },
        onPanResponderRelease: () => {
          onDrawingChange?.(false);
          const stroke = current.current;
          current.current = [];
          setLive([]);
          if (!stroke.length) return;
          // Update local strokes, then notify the parent (never inside a state updater).
          const next = [...strokesRef.current, stroke];
          strokesRef.current = next;
          setStrokes(next);
          emit(next);
        },
        onPanResponderTerminate: () => onDrawingChange?.(false),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const clear = () => {
    strokesRef.current = [];
    setStrokes([]);
    setLive([]);
    current.current = [];
    onChange(null);
  };

  return (
    <View style={styles.wrap}>
      <View
        style={[styles.pad, { height, borderColor: colors.border, backgroundColor: '#FFFFFF' }]}
        onLayout={(e) => (size.current = { width: e.nativeEvent.layout.width, height })}
        accessible
        accessibilityLabel="Signature area. Draw your signature with your finger."
        {...responder.panHandlers}
      >
        <Svg width="100%" height="100%">
          {strokes.map((s, i) => (
            <Path key={i} d={toPath(s)} stroke="#111" strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {live.length > 0 && (
            <Path d={toPath(live)} stroke="#111" strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </Svg>
        {!strokes.length && !live.length && (
          <Text style={[styles.placeholder, { color: colors.textMuted, fontSize: scaleFont(14) }]} pointerEvents="none">
            Sign here with your finger
          </Text>
        )}
        <View style={[styles.baseline, { backgroundColor: colors.border }]} pointerEvents="none" />
      </View>
      <TouchableOpacity style={styles.clearBtn} onPress={clear} accessibilityRole="button" accessibilityLabel="Clear signature">
        <Eraser size={16} color={colors.text} />
        <Text style={{ color: colors.text, fontWeight: '600', fontSize: scaleFont(13) }}>Clear signature</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  pad: { borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 18, overflow: 'hidden' },
  placeholder: { position: 'absolute', alignSelf: 'center', top: '42%' },
  baseline: { position: 'absolute', left: 20, right: 20, bottom: 36, height: 1 },
  clearBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-end', padding: 8, minHeight: 40 },
});
