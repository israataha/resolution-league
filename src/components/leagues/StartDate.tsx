import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Body } from '@/components/ui/Text';
import { brand } from '@/theme/brand';

export const formatStartDay = (date: Date) =>
  date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

export function nextMonday() {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + ((8 - day.getDay()) % 7 || 7));
  return day;
}

export function StartDate({ value, onChange }: { value: Date; onChange: (date: Date) => void }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(new Date(value.getFullYear(), value.getMonth(), 1));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const monthDays = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const previous = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const previousAllowed = month.getTime() > new Date(today.getFullYear(), today.getMonth(), 1).getTime();
  return <View style={{ gap: 8 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Starts: ${formatStartDay(value)}`}
      accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.field}>
      <Body weight="medium">{formatStartDay(value)}</Body>
    </Pressable>
    {open && <View style={styles.calendar}>
      <View style={styles.month}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month" disabled={!previousAllowed} onPress={() => setMonth(previous)} style={styles.arrow}><Body color={previousAllowed ? brand.ink : brand.stone}>‹</Body></Pressable>
        <Body weight="bold">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Body>
        <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} style={styles.arrow}><Body>›</Body></Pressable>
      </View>
      <View style={styles.days}>
        {['S','M','T','W','T','F','S'].map((d,i) => <View key={i} style={styles.day}><Body size={12} muted>{d}</Body></View>)}
        {Array.from({ length: month.getDay() }, (_, i) => <View key={'blank' + i} style={styles.day} />)}
        {Array.from({ length: monthDays }, (_, i) => {
          const date = new Date(month.getFullYear(), month.getMonth(), i + 1);
          const selected = date.getTime() === value.getTime();
          return <Pressable key={'date' + i} accessibilityRole="button" accessibilityLabel={formatStartDay(date)} accessibilityState={{ selected, disabled: date < today }}
            disabled={date < today} onPress={() => { onChange(date); setOpen(false); }} style={[styles.day, selected && { backgroundColor: '#FFEDE4' }]}>
            <Body color={date < today ? '#8c8790' : brand.ink}>{i + 1}</Body>
          </Pressable>;
        })}
      </View>
    </View>}
  </View>;
}
const styles = StyleSheet.create({
  field: { backgroundColor: brand.white, borderColor: brand.stone, borderWidth: 1.5, borderRadius: 14, padding: 14 },
  calendar: { backgroundColor: brand.white, borderColor: brand.stone, borderWidth: 1.5, padding: 10, borderRadius: 16 },
  month: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  arrow: { padding: 12 }, days: { flexDirection: 'row', flexWrap: 'wrap' },
  day: { width: '14.2857%', minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
});
