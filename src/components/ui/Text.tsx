import { Text as RNText, type TextProps, StyleSheet } from 'react-native';

import { brand, fonts, ink } from '@/theme/brand';

type Props = TextProps & { size?: number; color?: string };

/** Fraunces Bold, for titles and names. */
export function Heading({ size = 22, color = brand.ink, style, ...rest }: Props) {
  return <RNText {...rest} style={[styles.heading, { fontSize: size, color }, style]} />;
}

type BodyProps = Props & {
  weight?: 'regular' | 'medium' | 'bold';
  muted?: boolean;
};

/** DM Sans, for everything else. */
export function Body({ size = 15, weight = 'regular', muted, color, style, ...rest }: BodyProps) {
  const family = weight === 'bold' ? fonts.bodyBold : weight === 'medium' ? fonts.bodyMedium : fonts.body;
  return (
    <RNText
      {...rest}
      style={[{ fontFamily: family, fontSize: size, color: color ?? (muted ? ink.muted : brand.ink) }, style]}
    />
  );
}

/** Small uppercase section label ("LEAGUE GOAL", "REFLECTION"). */
export function Label({ style, ...rest }: TextProps) {
  return <RNText {...rest} style={[styles.label, style]} />;
}

const styles = StyleSheet.create({
  heading: { fontFamily: fonts.heading, letterSpacing: -0.2 },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    letterSpacing: 0.84,
    textTransform: 'uppercase',
    color: ink.muted,
  },
});
