// SplashAnimation.tsx: the Resolution League splash with the flag being planted.
// Needs react-native-svg (`npx expo install react-native-svg`). Uses React Native's
// built-in Animated API, no Reanimated required. transformOrigin needs RN 0.74 or later.
//
// Usage: show this right after the native splash hides, then navigate in onDone.
//   <SplashAnimation onDone={() => router.replace('/sign-in')} />

import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G, Path, SvgXml } from 'react-native-svg';

const INK = '#2B2633';
const FLAG = 'M150 18 C170 12 188 30 212 28 C193 38 174 44 150 54 Z';
const STAR = 'M171.0 24.5 L173.1 30.1 L179.1 30.4 L174.4 34.1 L176.0 39.9 L171.0 36.6 L166.0 39.9 L167.6 34.1 L162.9 30.4 L168.9 30.1 Z';
const BLOCKS = [
  { d: 'M14 205 L18 162 Q19 150 31 150 L74 150 Q86 150 87 162 L90 205 Z', fill: '#7CAEDB', delay: 0 },
  { d: 'M56 205 L62 134 Q64 121 77 121 L128 121 Q141 121 142 134 L147 205 Z', fill: '#FFF1E2', delay: 60 },
  { d: 'M100 205 L111 94 Q113 80 127 80 L176 80 Q190 80 192 94 L206 205 Z', fill: '#FF6F61', delay: 120 },
];

// Vector background: sky, clouds, mountain, hills and pines (same as splash-background.svg)
export const SPLASH_BACKGROUND = `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844" viewBox="0 0 390 844" preserveAspectRatio="xMidYMax slice">
<defs>
<linearGradient id="rn-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFB39E"></stop><stop offset=".4" stop-color="#FFD3C2"></stop><stop offset=".66" stop-color="#FFF1E6"></stop><stop offset=".8" stop-color="#FFF9F3"></stop></linearGradient>
<linearGradient id="rn-mtn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8FB9E2"></stop><stop offset="1" stop-color="#B9D6EE"></stop></linearGradient>
<linearGradient id="rn-hill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A8D88E"></stop><stop offset="1" stop-color="#86C473"></stop></linearGradient>
</defs>
<rect width="390" height="844" fill="url(#rn-sky)"></rect>
<g transform="translate(-28 168) scale(1.35)" opacity="0.9"><path d="M8 40 C-6 40 -6 18 12 18 C14 4 36 0 44 12 C52 -4 82 -2 86 16 C104 12 112 34 98 40 Z" fill="#FFFFFF"></path><path d="M10 40 H98 C96 44 92 46 86 46 H18 C14 46 11 44 10 40 Z" fill="#FBE2D6"></path></g><g transform="translate(262 276) scale(1.15)" opacity="0.9"><path d="M8 40 C-6 40 -6 18 12 18 C14 4 36 0 44 12 C52 -4 82 -2 86 16 C104 12 112 34 98 40 Z" fill="#FFFFFF"></path><path d="M10 40 H98 C96 44 92 46 86 46 H18 C14 46 11 44 10 40 Z" fill="#FBE2D6"></path></g><g transform="translate(-22 520) scale(0.95)" opacity="0.8"><path d="M8 40 C-6 40 -6 18 12 18 C14 4 36 0 44 12 C52 -4 82 -2 86 16 C104 12 112 34 98 40 Z" fill="#FFFFFF"></path><path d="M10 40 H98 C96 44 92 46 86 46 H18 C14 46 11 44 10 40 Z" fill="#FBE2D6"></path></g><g transform="translate(300 560) scale(0.85)" opacity="0.8"><path d="M8 40 C-6 40 -6 18 12 18 C14 4 36 0 44 12 C52 -4 82 -2 86 16 C104 12 112 34 98 40 Z" fill="#FFFFFF"></path><path d="M10 40 H98 C96 44 92 46 86 46 H18 C14 46 11 44 10 40 Z" fill="#FBE2D6"></path></g>
<path d="M40 732 C90 700 150 640 192 604 Q205 593 218 604 C262 642 320 700 372 732 Z" fill="url(#rn-mtn)"></path>
<path d="M205 597 Q199 600 192 606 L170 628 L184 625 L193 637 L204 627 L214 640 L224 628 L240 631 L218 606 Q211 600 205 597 Z" fill="#FFFFFF"></path>
<path d="M0 712 C70 672 150 676 230 716 L230 844 L0 844 Z" fill="url(#rn-hill)"></path>
<path d="M70 790 C170 700 300 672 390 698 L390 844 L70 844 Z" fill="#94CF7F"></path>
<path d="M40 772 C140 730 270 736 390 780 L390 844 L40 844 Z" fill="#D9DD7E"></path>
<rect x="230.0" y="788.5" width="4.1" height="7.0" rx="2" fill="#6B4A3A"></rect><path d="M232 734.0 Q235.5 746.5 241.9 761.8 Q232 758.4 222.1 761.8 Q228.5 746.5 232 734.0 Z" fill="#3B7F5A"></path><path d="M232 750.2 Q236.9 762.8 246.0 778.1 Q232 774.6 218.0 778.1 Q227.1 762.8 232 750.2 Z" fill="#2F6B4F"></path><path d="M232 764.2 Q238.3 776.7 250.0 792.0 Q232 788.5 214.0 792.0 Q225.7 776.7 232 764.2 Z" fill="#3B7F5A"></path><rect x="269.4" y="765.6" width="5.2" height="8.9" rx="2" fill="#6B4A3A"></rect><path d="M272 696.0 Q276.4 712.0 284.6 731.5 Q272 727.1 259.4 731.5 Q267.6 712.0 272 696.0 Z" fill="#2F6B4F"></path><path d="M272 716.7 Q278.3 732.7 289.9 752.2 Q272 747.8 254.1 752.2 Q265.7 732.7 272 716.7 Z" fill="#3B7F5A"></path><path d="M272 734.5 Q280.0 750.5 294.9 770.0 Q272 765.6 249.1 770.0 Q264.0 750.5 272 734.5 Z" fill="#2F6B4F"></path><rect x="123.3" y="767.4" width="5.3" height="9.1" rx="2" fill="#6B4A3A"></rect><path d="M126 696.0 Q130.5 712.4 139.0 732.5 Q126 727.9 113.0 732.5 Q121.5 712.4 126 696.0 Z" fill="#3B7F5A"></path><path d="M126 717.3 Q132.4 733.7 144.4 753.8 Q126 749.2 107.6 753.8 Q119.6 733.7 126 717.3 Z" fill="#2F6B4F"></path><path d="M126 735.5 Q134.2 751.9 149.6 772.0 Q126 767.4 102.4 772.0 Q117.8 751.9 126 735.5 Z" fill="#3B7F5A"></path>
<rect x="313.5" y="786.3" width="9.0" height="15.4" rx="2" fill="#6B4A3A"></rect><path d="M318 666.0 Q325.6 693.6 339.8 727.4 Q318 719.8 296.2 727.4 Q310.4 693.6 318 666.0 Z" fill="#2F6B4F"></path><path d="M318 701.8 Q328.8 729.5 349.0 763.3 Q318 755.6 287.0 763.3 Q307.2 729.5 318 701.8 Z" fill="#3B7F5A"></path><path d="M318 732.6 Q331.9 760.2 357.7 794.0 Q318 786.3 278.3 794.0 Q304.1 760.2 318 732.6 Z" fill="#2F6B4F"></path><rect x="73.5" y="786.3" width="9.0" height="15.4" rx="2" fill="#6B4A3A"></rect><path d="M78 666.0 Q85.6 693.6 99.8 727.4 Q78 719.8 56.2 727.4 Q70.4 693.6 78 666.0 Z" fill="#2F6B4F"></path><path d="M78 701.8 Q88.8 729.5 109.0 763.3 Q78 755.6 47.0 763.3 Q67.2 729.5 78 701.8 Z" fill="#3B7F5A"></path><path d="M78 732.6 Q91.9 760.2 117.7 794.0 Q78 786.3 38.3 794.0 Q64.1 760.2 78 732.6 Z" fill="#2F6B4F"></path>
<rect x="355.1" y="800.2" width="13.7" height="23.5" rx="2" fill="#6B4A3A"></rect><path d="M362 616.0 Q373.7 658.3 395.4 710.1 Q362 698.3 328.6 710.1 Q350.3 658.3 362 616.0 Z" fill="#3B7F5A"></path><path d="M362 670.9 Q378.6 713.2 409.4 765.0 Q362 753.2 314.6 765.0 Q345.4 713.2 362 670.9 Z" fill="#2F6B4F"></path><path d="M362 717.9 Q383.3 760.3 422.8 812.0 Q362 800.2 301.2 812.0 Q340.7 760.3 362 717.9 Z" fill="#3B7F5A"></path><rect x="18.8" y="799.6" width="14.4" height="24.7" rx="2" fill="#6B4A3A"></rect><path d="M26 606.0 Q38.3 650.5 61.1 704.9 Q26 692.5 -9.1 704.9 Q13.7 650.5 26 606.0 Z" fill="#3B7F5A"></path><path d="M26 663.7 Q43.4 708.2 75.8 762.6 Q26 750.2 -23.8 762.6 Q8.6 708.2 26 663.7 Z" fill="#2F6B4F"></path><path d="M26 713.1 Q48.4 757.6 89.9 812.0 Q26 799.6 -37.9 812.0 Q3.6 757.6 26 713.1 Z" fill="#3B7F5A"></path>
<path d="M0 796 C90 768 200 776 300 804 C340 814 372 810 390 802 L390 844 L0 844 Z" fill="#6DB866"></path>
<path d="M0 826 C120 810 260 812 390 826 L390 844 L0 844 Z" fill="#5AA85A"></path>
</svg>`;

function Layer({ size, children }: { size: number; children: React.ReactNode }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 220 220" style={StyleSheet.absoluteFill}>
      {children}
    </Svg>
  );
}

export function SplashAnimation({ size = 230, onDone }: { size?: number; onDone?: () => void }) {
  const { width, height } = useWindowDimensions();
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
      <SvgXml xml={SPLASH_BACKGROUND} width={width} height={height} preserveAspectRatio="xMidYMax slice" style={StyleSheet.absoluteFill} />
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
