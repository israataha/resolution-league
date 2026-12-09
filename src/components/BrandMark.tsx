import Svg, { Circle, Path } from 'react-native-svg';

const INK = '#2B2633';

/** The static logo: three podiums with a flag on top (same drawing as the splash). */
export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 220 220" accessibilityLabel="Resolution League">
      <Path d="M150 84 V20" stroke={INK} strokeWidth={7} strokeLinecap="round" fill="none" />
      <Path d="M150 18 C170 12 188 30 212 28 C193 38 174 44 150 54 Z" fill="#FF6F61" stroke={INK} strokeWidth={6} strokeLinejoin="round" />
      <Path
        d="M171.0 24.5 L173.1 30.1 L179.1 30.4 L174.4 34.1 L176.0 39.9 L171.0 36.6 L166.0 39.9 L167.6 34.1 L162.9 30.4 L168.9 30.1 Z"
        fill="#FFFFFF"
      />
      <Circle cx={150} cy={15} r={8} fill={INK} />
      <Path d="M100 205 L111 94 Q113 80 127 80 L176 80 Q190 80 192 94 L206 205 Z" fill="#FF6F61" stroke={INK} strokeWidth={7} strokeLinejoin="round" />
      <Path d="M56 205 L62 134 Q64 121 77 121 L128 121 Q141 121 142 134 L147 205 Z" fill="#FFF1E2" stroke={INK} strokeWidth={7} strokeLinejoin="round" />
      <Path d="M14 205 L18 162 Q19 150 31 150 L74 150 Q86 150 87 162 L90 205 Z" fill="#7CAEDB" stroke={INK} strokeWidth={7} strokeLinejoin="round" />
    </Svg>
  );
}
