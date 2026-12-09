import * as Haptics from 'expo-haptics';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, ReduceMotion, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icons/Icon';
import { Body } from '@/components/ui/Text';
import { brand } from '@/theme/brand';

const FeedbackContext = createContext<() => void>(() => {});
export const useCheckinFeedback = () => useContext(FeedbackContext);
const enter = FadeInDown.duration(180).reduceMotion(ReduceMotion.System);

export function CheckinFeedbackProvider({ children }: { children: ReactNode }) {
  const [revision, setRevision] = useState(0);
  const sequence = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  useEffect(() => () => clearTimeout(timer.current), []);
  const celebrate = useCallback(() => {
    if (Platform.OS === 'ios' || Platform.OS === 'android') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    clearTimeout(timer.current);
    setRevision(++sequence.current);
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility('Check-in saved');
    timer.current = setTimeout(() => setRevision(0), 2000);
  }, []);

  return <FeedbackContext.Provider value={celebrate}>
    {children}
    {revision > 0 && <View pointerEvents="none" style={[styles.overlay, { top: insets.top + 14 }]}>
      <Animated.View key={revision} entering={reducedMotion ? undefined : enter} style={styles.toast}
        accessibilityRole="alert" accessibilityLiveRegion="polite">
        <Icon name="medal" size={28} />
        <Body weight="bold">Check-in saved</Body>
      </Animated.View>
    </View>}
  </FeedbackContext.Provider>;
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', left: 12, right: 12, alignItems: 'center', zIndex: 20 },
  toast: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 18, borderRadius: 24, backgroundColor: brand.mint, borderWidth: 1, borderColor: '#86BC98' },
});
