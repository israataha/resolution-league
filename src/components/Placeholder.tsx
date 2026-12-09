import { Stack } from 'expo-router';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { brand, fonts } from '@/theme/brand';

/** Temporary body for screens that are not built yet. Shows what the screen will call. */
export function Placeholder({ title, calls }: { title: string; calls: string[] }) {
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title }} />
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.label}>Calls</Text>
      {calls.map((c) => (
        <Text key={c} style={styles.call}>
          {c}
        </Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: brand.cream },
  content: { padding: 24, gap: 8 },
  title: { fontFamily: fonts.heading, fontSize: 28, color: brand.ink },
  label: { fontFamily: fonts.bodyBold, fontSize: 12, color: brand.ink, opacity: 0.6, marginTop: 16, textTransform: 'uppercase' },
  call: { fontFamily: fonts.body, fontSize: 15, color: brand.ink },
});
