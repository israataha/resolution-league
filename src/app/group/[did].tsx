import { Link, router, useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { usePublicGroup } from '@/api/hooks';
import { useSession } from '@/auth/session';
import { OpenLeagueCard } from '@/components/LeagueRows';
import { Avatar } from '@/components/ui/Avatar';
import { Button, Card } from '@/components/ui/primitives';
import { ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading } from '@/components/ui/Text';
import { brand, radius } from '@/theme/brand';

export default function GroupPage() {
  const { did } = useLocalSearchParams<{ did: string }>();
  const { actor } = useSession();
  const groupQuery = usePublicGroup(did);
  const detail = groupQuery.data;
  return (
    <Screen header={<ScreenHeader title="Group" />} onRefresh={groupQuery.refetch}>
      {groupQuery.isPending ? <LoadingState /> : groupQuery.isError ? (
        <ErrorState error={groupQuery.error} onRetry={groupQuery.refetch} />
      ) : detail && (
        <>
          <Card style={styles.profile}>
            <View style={styles.identity}>
              <Avatar actor={detail.group} size={64} />
              <View style={styles.name}>
                <Heading size={25}>{detail.group.displayName || detail.group.handle}</Heading>
                {detail.group.displayName && <Body muted size={14}>@{detail.group.handle}</Body>}
              </View>
            </View>
            <Link href={detail.group.url as `https://${string}`} target="_blank" rel="noopener noreferrer" asChild>
              <Pressable accessibilityRole="link" style={styles.action}>
                <Body color={brand.white} weight="bold">Join on Grain ↗</Body>
              </Pressable>
            </Link>
            <Body muted size={13}>Grain handles sign-in and group membership.</Body>
          </Card>
          <Heading size={20}>Upcoming leagues</Heading>
          {detail.upcomingLeagues.length === 0 ? (
            <Body muted>No upcoming public leagues are listed for this group.</Body>
          ) : detail.upcomingLeagues.map(league => league.joined ? (
            <Card key={league.id} style={styles.profile}>
              <Heading size={18}>{league.name}</Heading>
              <Button title="View league" variant="secondary" onPress={() => router.push({ pathname: '/league/[id]', params: { id: league.id } })} />
            </Card>
          ) : <OpenLeagueCard key={league.id} league={league} />)}
          {actor && (
            <Button title="Start a group league" variant="secondary" onPress={() => router.push({ pathname: '/start-league', params: { groupDid: did } })} />
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: { padding: 16, gap: 12 },
  identity: { alignItems: 'center', flexDirection: 'row', gap: 14 },
  name: { flex: 1, minWidth: 0, gap: 3 },
  action: {
    alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: 16,
    borderRadius: radius.button, backgroundColor: brand.deepCoral,
  },
});
