import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import type { Duration } from '@/api/contract';
import { useOpenLeagues } from '@/api/hooks';
import { Icon } from '@/components/icons/Icon';
import { OpenLeagueCard } from '@/components/LeagueRows';
import { Button, inputStyle, Segmented } from '@/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Label } from '@/components/ui/Text';
import { useDebounced } from '@/lib/useDebounced';

type Filter = 'all' | Duration;
const filters: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'annual', label: 'Year' },
];

export default function FindLeaguesScreen() {
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const q = useDebounced(text.trim(), 300);
  const open = useOpenLeagues({ q: q || undefined, duration: filter === 'all' ? undefined : filter });

  return (
    <Screen header={<ScreenHeader title="Find a league" />} refreshing={open.isRefetching} onRefresh={open.refetch}>
      <View nativeID="league-search" style={styles.search}>
        <Icon name="search" size={20} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Reading, running, writing…"
          placeholderTextColor="#9A93A0"
          accessibilityLabel="Search open leagues"
          returnKeyType="search"
          autoCorrect={false}
          style={styles.searchInput}
        />
      </View>
      <Segmented label="League length" options={filters} value={filter} onChange={setFilter} />
      <Label>Open to anyone</Label>
      {open.isPending ? (
        <LoadingState />
      ) : open.isError ? (
        <ErrorState error={open.error} onRetry={open.refetch} />
      ) : open.data.length === 0 ? (
        <EmptyState title="No leagues match" message="Try a different search or length." />
      ) : (
        open.data.map((l) => <OpenLeagueCard key={l.id} league={l} />)
      )}
      <Button title="Start a league" icon="plus" variant="secondary" onPress={() => router.push('/start-league')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: { ...inputStyle, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontFamily: inputStyle.fontFamily, fontSize: 16, color: inputStyle.color, minHeight: 48 },
});
