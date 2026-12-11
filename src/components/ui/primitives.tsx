import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Icon, type IconName } from '@/components/icons/Icon';
import { brand, fonts, ink, pillTones, radius, type PillTone } from '@/theme/brand';
import { Body } from './Text';

// ---------- Card ----------

type CardProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
};

/** White card with a stone border and a solid bottom edge. Pressable when given onPress. */
export function Card({ children, style, onPress, accessibilityLabel }: CardProps) {
  if (!onPress) return <View style={[styles.card, style]}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed, style]}>
      {children}
    </Pressable>
  );
}

// ---------- Button ----------

type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  title: string;
  variant?: 'primary' | 'secondary';
  icon?: IconName;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Primary is deep coral with white text; secondary is cream with a stone border. */
export function Button({ title, variant = 'primary', icon, loading, disabled, style, ...rest }: ButtonProps) {
  const primary = variant === 'primary';
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      {...rest}
      style={({ pressed }) => [
        primary ? styles.primary : styles.secondary,
        pressed && (primary ? styles.primaryPressed : styles.secondaryPressed),
        off && styles.disabled,
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={primary ? brand.white : brand.ink} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={22} /> : null}
          <Body weight="bold" size={primary ? 16 : 15} color={primary ? brand.white : brand.ink}>
            {title}
          </Body>
        </>
      )}
    </Pressable>
  );
}

const ICON_BUTTON_GLYPH = 22;

/**
 * Some glyphs aren't centred in their 64-unit viewBox: the back chevron spans x 17 to 39,
 * so its centre sits 4 units left. Shift by that share of the glyph size to centre it.
 */
const opticalOffset: Partial<Record<IconName, number>> = { back: 4 / 64 };

/** Round icon-only button (search, close, back, add). */
export function IconButton({
  icon,
  label,
  onPress,
  filled,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  filled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [styles.iconButton, filled && styles.iconButtonFilled, pressed && { opacity: 0.7 }]}>
      <View style={{ transform: [{ translateX: (opticalOffset[icon] ?? 0) * ICON_BUTTON_GLYPH }] }}>
        <Icon name={icon} size={ICON_BUTTON_GLYPH} color={filled ? brand.white : undefined} />
      </View>
    </Pressable>
  );
}

// ---------- Pill ----------

export function Pill({ label, tone = 'coral', icon }: { label: string; tone?: PillTone; icon?: IconName }) {
  const t = pillTones[tone];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      {icon ? <Icon name={icon} size={14} /> : null}
      <Body size={12} weight="bold" color={t.fg}>
        {label}
      </Body>
    </View>
  );
}

// ---------- Segmented control ----------

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <View style={styles.segmented} accessibilityRole="tablist" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[styles.segment, on && styles.segmentOn]}>
            <Body size={14} weight="bold" color={on ? brand.white : brand.ink}>
              {o.label}
            </Body>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------- Progress bar ----------

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel={label}>
      <View style={[styles.fill, { width: `${pct * 100}%` }]} />
    </View>
  );
}

// ---------- Text input frame ----------

export const inputStyle = {
  minHeight: 52,
  borderRadius: radius.button,
  borderWidth: 1.5,
  borderColor: brand.stone,
  backgroundColor: brand.white,
  paddingHorizontal: 16,
  fontFamily: fonts.body,
  fontSize: 16,
  color: brand.ink,
} as const;

export const multilineInputStyle = {
  ...inputStyle,
  paddingVertical: 13,
  lineHeight: 22,
  textAlignVertical: 'top',
} as const;

const styles = StyleSheet.create({
  card: {
    backgroundColor: brand.white,
    borderWidth: 1.5,
    borderColor: brand.stone,
    borderRadius: radius.card,
    boxShadow: `0 3px 0 ${brand.stone}`,
  },
  cardPressed: { borderColor: brand.peach },
  primary: {
    minHeight: 52,
    borderRadius: radius.button,
    backgroundColor: brand.deepCoral,
    boxShadow: `0 3px 0 ${ink.deepCoralDark}`,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 20,
  },
  primaryPressed: { backgroundColor: '#A3362E', transform: [{ translateY: 2 }], boxShadow: `0 1px 0 ${ink.deepCoralDark}` },
  secondary: {
    minHeight: 48,
    borderRadius: radius.button,
    backgroundColor: brand.cream,
    borderWidth: 1.5,
    borderColor: brand.stone,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  secondaryPressed: { borderColor: brand.peach },
  disabled: { opacity: 0.5 },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: brand.white,
    borderWidth: 1.5,
    borderColor: brand.stone,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonFilled: { backgroundColor: brand.deepCoral, borderColor: brand.deepCoral },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: brand.white,
    borderWidth: 1.5,
    borderColor: brand.stone,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  segment: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segmentOn: { backgroundColor: brand.deepCoral },
  track: { height: 8, borderRadius: 4, backgroundColor: brand.stone, overflow: 'hidden', flex: 1 },
  fill: { height: '100%', borderRadius: 4, backgroundColor: brand.coral },
});
