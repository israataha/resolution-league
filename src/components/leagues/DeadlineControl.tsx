import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Body } from '@/components/ui/Text';
import { inputStyle } from '@/components/ui/primitives';
import { type WeeklyDeadline, weekdays } from '@/lib/leagueDeadlines';
import { brand } from '@/theme/brand';

export function DeadlineControl({ label, value, onChange }: { label: string; value: WeeklyDeadline; onChange: (v: WeeklyDeadline) => void }) {
  return <View style={styles.section}>
    <Body size={14} weight="bold">{label}</Body>
    <View style={styles.days}>
      {weekdays.map((day, weekday) => <Pressable key={day} accessibilityRole="radio" accessibilityLabel={`${label} on ${day}`}
        accessibilityState={{ checked: value.weekday === weekday }} onPress={() => onChange({ ...value, weekday })}
        style={[styles.day, value.weekday === weekday && styles.selected]}><Body size={13}>{day.slice(0, 3)}</Body></Pressable>)}
    </View>
    <TextInput accessibilityLabel={`${label} time (24-hour)`} value={value.time} onChangeText={time => onChange({ ...value, time })}
      placeholder="HH:MM" autoCorrect={false} autoCapitalize="none" maxLength={5} style={inputStyle} />
  </View>;
}
const styles = StyleSheet.create({
  section: { gap: 6 }, days: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  day: { borderWidth: 1, borderColor: brand.stone, borderRadius: 10, paddingHorizontal: 9, minHeight: 40, justifyContent: 'center', backgroundColor: brand.white },
  selected: { borderColor: brand.deepCoral, backgroundColor: '#FFEDE4' },
});
