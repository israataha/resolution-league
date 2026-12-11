import { Pressable, StyleSheet, View } from 'react-native';

import { Body } from '@/components/ui/Text';
import { ScheduleSelect } from './ScheduleSelect';
import { type WeeklyDeadline, weekdays } from '@/lib/leagueDeadlines';
import { brand } from '@/theme/brand';

const hours = Array.from({ length: 12 }, (_, index) => String(index + 1));
const minutes = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'));
const periods = ['AM', 'PM'] as const;

export function DeadlineControl({ label, value, onChange }: { label: string; value: WeeklyDeadline; onChange: (v: WeeklyDeadline) => void }) {
  const [hour, minute] = value.time.split(':');
  const clockHour = String(Number(hour) % 12 || 12);
  const period = Number(hour) >= 12 ? 'PM' : 'AM';
  function selectTime(h: string, m: string, p: string) {
    const hour24 = Number(h) % 12 + (p === 'PM' ? 12 : 0);
    onChange({ ...value, time: `${String(hour24).padStart(2, '0')}:${m}` });
  }
  return <View style={styles.section}>
    <Body size={14} weight="bold">{label}</Body>
    <View style={styles.days}>
      {weekdays.map((day, weekday) => <Pressable key={day} accessibilityRole="radio" accessibilityLabel={`${label} on ${day}`}
        accessibilityState={{ checked: value.weekday === weekday }} onPress={() => onChange({ ...value, weekday })}
        style={[styles.day, value.weekday === weekday && styles.selected]}><Body size={13}>{day.slice(0, 3)}</Body></Pressable>)}
    </View>
    <View style={styles.clock}>
      <View style={styles.part}><ScheduleSelect label={`${label} hour`} value={clockHour} options={hours} onChange={h => selectTime(h, minute, period)} /></View>
      <Body>:</Body>
      <View style={styles.part}><ScheduleSelect label={`${label} minute`} value={minute} options={minutes} onChange={m => selectTime(clockHour, m, period)} /></View>
      <View style={styles.part}><ScheduleSelect label={`${label} AM or PM`} value={period} options={periods} onChange={p => selectTime(clockHour, minute, p)} /></View>
    </View>
  </View>;
}
const styles = StyleSheet.create({
  section: { gap: 6 }, days: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  day: { borderWidth: 1, borderColor: brand.stone, borderRadius: 10, paddingHorizontal: 9, minHeight: 40, justifyContent: 'center', backgroundColor: brand.white },
  clock: { alignItems: 'center', flexDirection: 'row', gap: 8, maxWidth: 340 },
  part: { flex: 1, minWidth: 0 },
  selected: { borderColor: brand.deepCoral, backgroundColor: '#FFEDE4' },
});
