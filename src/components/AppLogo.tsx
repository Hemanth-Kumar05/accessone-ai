import React from 'react';
import { Image, StyleSheet, View, ViewStyle } from 'react-native';

const LOGO_SOURCE = require('../../assets/logo.png');

interface AppLogoProps {
  size?: number;
  borderRadius?: number;
  style?: ViewStyle;
}

export const AppLogo: React.FC<AppLogoProps> = ({
  size = 40,
  borderRadius,
  style,
}) => {
  const radius = borderRadius ?? Math.round(size * 0.28);
  return (
    <View
      style={[
        styles.wrapper,
        {
          width: size,
          height: size,
          borderRadius: radius,
        },
        style,
      ]}
    >
      <Image
        source={LOGO_SOURCE}
        style={{ width: size * 0.88, height: size * 0.88, borderRadius: radius }}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
