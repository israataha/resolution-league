import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { useLeague, useStandings } from '@/api/hooks';
import { useMe } from '@/api/session-context';
import { Icon } from '@/components/icons/Icon';
import { Avatar, displayName } from '@/components/ui/Avatar';
import { Card, Pill } from '@/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading } from '@/components/ui/Text';
import { dayTime, plural } from '@/lib/format';
import { brand } from '@/theme/brand';

export default function StandingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const standings = useStandings(id);
  const league = useLeague(id);
  const me = useMe().data;

  const s = standings.data;
  const header = (
    <ScreenHeader
      title="Standings"
      subtitle={s ? `${s.league.name} · ${s.throughRound ? `through week ${s.throughRound}` : 'no rounds closed yet'}` : undefined}
    />
  );
  if (standings.isPending) return <Screen header={header}><LoadingState /></Screen>;
  if (standings.isError) return <Screen header={header}><ErrorState error={standings.error} onRetry={standings.refetch} /></Screen>;
  if (!s || s.standings.length === 0) {
    return (
      <Screen header={header}>
        <EmptyState icon="leaderboard" title="No points yet" message="Standings start once the first round's voting closes." />
      </Screen>
    );
  }

  // The next round whose votes will count, for the footnote.
  const l = league.data;
  const pending = l && l.round.status === 'voting' ? l.round : undefined;

  return (
    <Screen header={header} refreshing={standings.isRefetching} onRefresh={standings.refetch}>
      <View style={styles.hero}>
        <Icon name="trophy" size={72} />
      </View>
      {s.standings.map((row) => {
        const leader = row.rank === 1;
        const mine = row.actor.did === me?.did;
        return (
          <Card
            key={row.actor.did}
            style={[styles.row, leader && styles.leader, mine && styles.mine]}
            accessibilityLabel={`Rank ${row.rank}: ${displayName(row.actor, me?.did)}, ${row.points} points`}>
            {leader ? <Icon name="crown" size={28} /> : <Heading size={20} style={styles.rank}>{row.rank}</Heading>}
            <Avatar actor={row.actor} size={40} />
            <View style={{ flex: 1 }}>
              <Body weight="bold">{displayName(row.actor, me?.did)}</Body>
              {row.roundWins ? (
                <Body size={13} muted>
                  {plural(row.roundWins, 'round win')}
                </Body>
              ) : null}
            </View>
            <Pill label={`${row.points} pts`} />
          </Card>
        );
      })}
      {pending ? (
        <Body size={13} muted style={styles.center}>
          Week {pending.n} counts once voting closes {dayTime(pending.votingClosesAt)}
        </Body>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 4 },
  row: { padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  leader: { borderColor: brand.gold, backgroundColor: '#FFFBEF' },
  mine: { borderColor: brand.peach },
  rank: { width: 28, textAlign: 'center' },
  center: { textAlign: 'center' },
});
