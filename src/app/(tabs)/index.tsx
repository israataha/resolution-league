import { CardGrid } from '@/components/web/CardGrid';
import { useDesktop } from '@/components/web/useDesktop';
import { Link, router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { useMyLeagues, useOpenLeagues } from '@/api/hooks';
import { BrandMark } from '@/components/BrandMark';
import { MyLeagueCard, OpenLeagueCard } from '@/components/LeagueRows';
import { Button, IconButton } from '@/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui/Screen';
import { Body, Heading } from '@/components/ui/Text';
import { brand } from '@/theme/brand';

export default function HomeScreen() {
  const desktop = useDesktop();
  const mine = useMyLeagues();
  const open = useOpenLeagues({});
  const refresh = () => {
    mine.refetch();
    open.refetch();
  };

  return (
    <Screen
      header={!desktop &&
        <View style={styles.header}>
          <View style={styles.brand}>
            <BrandMark size={40} />
            <Heading size={20} style={{ lineHeight: 21 }}>
              Resolution{'\n'}League
            </Heading>
          </View>
          <IconButton icon="search" label="Find leagues" onPress={() => router.push('/find-leagues')} />
        </View>
      }
      refreshing={mine.isRefetching}
      onRefresh={refresh}>
      <View style={styles.sectionRow}><Heading accessibilityRole="header">My leagues</Heading>
        <Button title="Start a league" variant="secondary" icon="plus" onPress={() => router.push('/start-league')} />
      </View>
      {mine.isPending ? (
        <LoadingState />
      ) : mine.isError ? (
        <ErrorState error={mine.error} onRetry={mine.refetch} />
      ) : mine.data.length === 0 ? (
        open.isPending ? <LoadingState /> : open.isError ? <ErrorState error={open.error} onRetry={open.refetch} /> :
        open.data.length ? <Body>Choose an open league below to join your first league.</Body> : (
          <EmptyState art="friends" title="No open leagues right now"
            message="Ask a friend for an invite link, or check back for an open league."
            action={<Button title="Check again" onPress={refresh} />} />
        )
      ) : (
        <CardGrid>{mine.data.map((l) => <MyLeagueCard key={l.id} league={l} />)}</CardGrid>
      )}

      {open.data?.length ? (
        <>
          <View style={styles.sectionRow}>
            <Heading accessibilityRole="header">Open leagues</Heading>
            <Link href="/find-leagues" accessibilityRole="link">
              <Body weight="bold" size={14} color={brand.deepCoral}>
                See all
              </Body>
            </Link>
          </View>
          <CardGrid>{(mine.data?.length === 0 ? open.data : open.data.slice(0, desktop ? 3 : 2)).map((l) => (
            <OpenLeagueCard key={l.id} league={l} compact />
          ))}</CardGrid>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 6 },
});
