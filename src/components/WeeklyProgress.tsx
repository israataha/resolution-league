import { Platform, Pressable, StyleSheet, View } from 'react-native';

import type { WeeklyProgress } from '@/api/contract';
import { ScheduleSelect } from '@/components/leagues/ScheduleSelect';
import { Segmented } from '@/components/ui/primitives';
import { Body, Heading } from '@/components/ui/Text';
import { progressDayLabel } from '@/lib/weeklyProgress';
import { brand } from '@/theme/brand';

const days = [0, 1, 2, 3, 4, 5, 6];
const dayTargets = days.map(day => String(day + 1));

function Checkbox({ label, checked, onPress }: { label: string; checked: boolean; onPress: () => void }) {
  if (Platform.OS === 'web') {
    return <label style={styles.choice}>
      <input type="checkbox" checked={checked} onChange={onPress}
        style={{ width: 22, height: 22, margin: 0, accentColor: brand.deepCoral }} />
      <Body size={14}>{label}</Body>
    </label>;
  }
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={onPress} style={styles.choice}>
    <View style={[styles.box, checked && styles.checked]}>
      {checked && <Body size={14} color="#fff" weight="bold" importantForAccessibility="no">✓</Body>}
    </View>
    <Body size={14}>{label}</Body>
  </Pressable>;
}

export function WeeklyProgressInput({ value, weekEnding, onChange }: {
  value: WeeklyProgress;
  weekEnding: string;
  onChange: (next: WeeklyProgress) => void;
}) {
  return <View style={styles.section}>
    <Heading accessibilityRole="header" size={20}>Goal progress</Heading>
    <Segmented label="Tracking frequency" value={value.mode} options={[{ value: 'once', label: 'Once this week' }, { value: 'days', label: 'Track by day' }]}
      onChange={mode => onChange(mode === 'once'
        ? { mode, completed: false }
        : { mode, weekEnding, targetDays: 7, completedDays: [] })} />
    {value.mode === 'once'
      ? <Checkbox label="I completed my goal" checked={value.completed} onPress={() => onChange({ ...value, completed: !value.completed })} />
      : <>
        <Body size={14} weight="bold">Target days per week</Body>
        <ScheduleSelect label="Target days per week" value={String(value.targetDays)} options={dayTargets}
          onChange={target => onChange({ ...value, targetDays: Number(target) })} />
        <Body size={14} muted>{value.completedDays.length} of {value.targetDays} target days checked</Body>
        <View style={styles.days}>
          {days.map(day => {
            const checked = value.completedDays.includes(day);
            return <Checkbox key={day} label={progressDayLabel(value.weekEnding, day)} checked={checked}
              onPress={() => onChange({ ...value, completedDays: checked
                ? value.completedDays.filter(selected => selected !== day)
                : [...value.completedDays, day] })} />;
          })}
        </View>
      </>}
  </View>;
}

export function WeeklyProgressSummary({ value }: { value: WeeklyProgress }) {
  if (value.mode === 'once') return <Body size={14}>{value.completed ? 'Goal completed' : 'Goal not completed'}</Body>;
  return <View style={styles.section}>
    <Body size={14}>{value.completedDays.length} of {value.targetDays} target days completed</Body>
    {value.completedDays.length > 0 && <Body size={13} muted>
      {value.completedDays.map(day => progressDayLabel(value.weekEnding, day)).join(' · ')}
    </Body>}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 8 },
  box: { width: 22, height: 22, borderRadius: 5, borderWidth: 1, borderColor: brand.ink, alignItems: 'center', justifyContent: 'center' },
  checked: { backgroundColor: brand.deepCoral, borderColor: brand.deepCoral },
});
