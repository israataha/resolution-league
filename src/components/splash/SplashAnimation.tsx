// SplashAnimation.tsx: the Resolution League splash with the flag being planted.
// Needs react-native-svg (`npx expo install react-native-svg`). Uses React Native's
// built-in Animated API, no Reanimated required. transformOrigin needs RN 0.74 or later.
//
// Usage: show this right after the native splash hides, then navigate in onDone.
//   <SplashAnimation onDone={() => router.replace('/sign-in')} />

import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { MountainBackground } from './MountainBackground';

const INK = '#2B2633';
const FLAG = 'M150 18 C170 12 188 30 212 28 C193 38 174 44 150 54 Z';
const STAR = 'M171.0 24.5 L173.1 30.1 L179.1 30.4 L174.4 34.1 L176.0 39.9 L171.0 36.6 L166.0 39.9 L167.6 34.1 L162.9 30.4 L168.9 30.1 Z';
const BLOCKS = [
  { d: 'M14 205 L18 162 Q19 150 31 150 L74 150 Q86 150 87 162 L90 205 Z', fill: '#7CAEDB', delay: 0 },
  { d: 'M56 205 L62 134 Q64 121 77 121 L128 121 Q141 121 142 134 L147 205 Z', fill: '#FFF1E2', delay: 60 },
  { d: 'M100 205 L111 94 Q113 80 127 80 L176 80 Q190 80 192 94 L206 205 Z', fill: '#FF6F61', delay: 120 },
];

function Layer({ size, children }: { size: number; children: React.ReactNode }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 220 220" style={StyleSheet.absoluteFill}>
      {children}
    </Svg>
  );
}

export function SplashAnimation({ size = 230, onDone }: { size?: number; onDone?: () => void }) {
  const { height } = useWindowDimensions();
  const k = size / 220;
  const [blocks] = useState(() => BLOCKS.map(() => new Animated.Value(0)));
  const [drop] = useState(() => new Animated.Value(-150 * k));
  const [flagOpacity] = useState(() => new Animated.Value(0));
  const [wave] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) {
        blocks.forEach((b) => b.setValue(1));
        drop.setValue(0);
        flagOpacity.setValue(1);
        setTimeout(() => onDone?.(), 600);
        return;
      }
      const t = (v: Animated.Value, toValue: number, duration: number, easing = Easing.out(Easing.cubic)) =>
        Animated.timing(v, { toValue, duration, easing, useNativeDriver: true });
      Animated.parallel([
        // 0–400ms: podiums rise one after another, with a small overshoot
        ...blocks.map((b, i) =>
          Animated.sequence([Animated.delay(BLOCKS[i].delay), t(b, 1.06, 300), t(b, 1, 100)]),
        ),
        // 400–900ms: flag drops onto the top podium, then 900–1500ms: it settles
        Animated.sequence([
          Animated.delay(400),
          Animated.parallel([t(flagOpacity, 1, 60), t(drop, 7 * k, 450)]),
          t(drop, -5 * k, 90, Easing.inOut(Easing.quad)),
          t(drop, 2 * k, 90, Easing.inOut(Easing.quad)),
          t(drop, 0, 90, Easing.inOut(Easing.quad)),
        ]),
        // then one wave of the flag
        Animated.sequence([Animated.delay(930), t(wave, 1, 560, Easing.inOut(Easing.quad))]),
      ]).start(() => onDone?.());
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const skewY = wave.interpolate({ inputRange: [0, 0.35, 0.7, 1], outputRange: ['0deg', '-5deg', '3deg', '0deg'] });
  const squash = wave.interpolate({ inputRange: [0, 0.35, 0.7, 1], outputRange: [1, 0.96, 1, 1] });

  return (
    <View style={styles.screen} accessibilityLabel="Resolution League">
      <MountainBackground />
      <View style={[styles.content, { paddingTop: height * 0.19 }]}>
        <View style={{ width: size, height: size }}>
          {/* flag: pole and knob drop; cloth and star also wave around the pole */}
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: flagOpacity, transform: [{ translateY: drop }] }]}>
            <Layer size={size}>
              <Path d="M150 84 V20" stroke={INK} strokeWidth={7} strokeLinecap="round" fill="none" />
            </Layer>
            <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: '68% 16%', transform: [{ skewY }, { scaleX: squash }] }]}>
              <Layer size={size}>
                <G>
                  <Path d={FLAG} fill="#FF6F61" stroke={INK} strokeWidth={6} strokeLinejoin="round" />
                  <Path d={STAR} fill="#FFFFFF" />
                </G>
              </Layer>
            </Animated.View>
            <Layer size={size}>
              <Circle cx={150} cy={15} r={8} fill={INK} />
            </Layer>
          </Animated.View>
          {/* podiums, back to front */}
          {[2, 1, 0].map((i) => (
            <Animated.View key={i} style={[StyleSheet.absoluteFill, { transformOrigin: '50% 93%', transform: [{ scaleY: blocks[i] }] }]}>
              <Layer size={size}>
                <Path d={BLOCKS[i].d} fill={BLOCKS[i].fill} stroke={INK} strokeWidth={7} strokeLinejoin="round" />
              </Layer>
            </Animated.View>
          ))}
        </View>
        <Text style={styles.title}>Resolution{'\n'}League</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFF9F3' },
  content: { flex: 1, alignItems: 'center' },
  // Load Fraunces with expo-font (@expo-google-fonts/fraunces): Fraunces_700Bold
  title: { fontFamily: 'Fraunces_700Bold', fontSize: 56, lineHeight: 56, color: INK, textAlign: 'center', marginTop: 10 },
});

export default SplashAnimation;
