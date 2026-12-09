import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import type { Checkin, RoundDetail } from '@/api/contract';
import { useRound } from '@/api/hooks';
import { useMe } from '@/api/session-context';
import { Podium } from '@/components/Podium';
import { ProofImage } from '@/components/ProofImage';
import { Avatar, displayName } from '@/components/ui/Avatar';
import { Button, Card, Pill } from '@/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading } from '@/components/ui/Text';
import { dayTime, plural, roundStatusPill } from '@/lib/format';
import { brand } from '@/theme/brand';

export default function RoundDetailScreen() {
  const { id, n } = useLocalSearchParams<{ id: string; n: string }>();
  const round = useRound(id, Number(n));
  const me = useMe().data;

  const subtitle = round.data
    ? [round.data.league.name, roundStatusPill[round.data.status].label.toLowerCase(), plural(round.data.ballotCount, 'ballot')].join(' · ')
    : undefined;
  const header = <ScreenHeader title={`Week ${n}`} subtitle={subtitle} />;
  if (round.isPending) return <Screen header={header}><LoadingState /></Screen>;
  if (round.isError) return <Screen header={header}><ErrorState error={round.error} onRetry={round.refetch} /></Screen>;

  const r = round.data;
  const pointsFor = new Map(r.results?.map((x) => [x.checkinId, x.points]));
  const sorted = r.results ? [...r.checkins].sort((a, b) => (pointsFor.get(b.id) ?? 0) - (pointsFor.get(a.id) ?? 0)) : r.checkins;

  return (
    <Screen header={header} refreshing={round.isRefetching} onRefresh={round.refetch}>
      {r.results?.length ? (
        <>
          <Podium entries={r.results.map((x) => ({ actor: x.author, name: displayName(x.author, me?.did), points: x.points, place: x.place }))} />
          <Body size={13} muted style={styles.center}>
            Each ballot gives 3 points to 1st, 2 to 2nd, 1 to 3rd
          </Body>
        </>
      ) : (
        <StatusNote round={r} leagueId={id} />
      )}

      <Heading accessibilityRole="header" style={{ marginTop: 8 }}>
        Check-ins
      </Heading>
      {sorted.length === 0 ? (
        <EmptyState art="none" icon="check-in" title="No check-ins yet" />
      ) : (
        sorted.map((c) => <CheckinRow key={c.id} checkin={c} points={pointsFor.get(c.id)} meDid={me?.did} />)
      )}
    </Screen>
  );
}

function StatusNote({ round: r, leagueId }: { round: RoundDetail; leagueId: string }) {
  if (r.status === 'voting') {
    return (
      <Card style={styles.note}>
        <Body weight="bold">Voting closes {dayTime(r.votingClosesAt)}</Body>
        <Body size={13} muted>
          Results show here once it closes.
        </Body>
        {r.myVote ? (
          <Pill label="You voted" tone="ok" />
        ) : (
          <Button title="Vote now" icon="vote" onPress={() => router.push(`/league/${leagueId}/round/${r.n}/vote`)} />
        )}
      </Card>
    );
  }
  if (r.status === 'checkin') {
    return (
      <Card style={styles.note}>
        <Body weight="bold">Check-ins due {dayTime(r.checkinDueAt)}</Body>
        <Body size={13} muted>
          Voting opens right after.
        </Body>
      </Card>
    );
  }
  return null;
}

function CheckinRow({ checkin: c, points, meDid }: { checkin: Checkin; points?: number; meDid?: string }) {
  return (
    <Card style={styles.row}>
      <Avatar actor={c.author} size={40} />
      <View style={{ flex: 1, gap: 2 }}>
        <Body weight="bold">{displayName(c.author, meDid)}</Body>
        {c.text ? <Body size={14}>{c.text}</Body> : null}
        {c.links.map((l) => (
          <Body key={l} size={13} color={brand.deepCoral} numberOfLines={1}>
            {l}
          </Body>
        ))}
      </View>
      {c.images[0] ? <ProofImage uri={c.images[0]} size={56} /> : null}
      {points !== undefined ? <Pill label={`${points} pts`} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  note: { padding: 14, gap: 8 },
  row: { padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
});
