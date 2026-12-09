import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { RoundSummary } from '@/api/contract';
import { useLeague, useRounds } from '@/api/hooks';
import { useMe } from '@/auth/session';
import { Chevron } from '@/components/LeagueRows';
import { displayName } from '@/components/ui/Avatar';
import { Button, Card, Pill, ProgressBar } from '@/components/ui/primitives';
import { ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading } from '@/components/ui/Text';
import { dayTime, monthDay, plural, roundStatusPill, shortDate } from '@/lib/format';

/** Upcoming rounds shown before "N more rounds". */
const UPCOMING_PREVIEW = 3;

export default function RoundsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const league = useLeague(id);
  const rounds = useRounds(id);
  const [showAll, setShowAll] = useState(false);

  const header = (
    <ScreenHeader
      title="Rounds"
      subtitle={league.data ? `${league.data.name} · ${plural(league.data.round.of, 'weekly round')}` : undefined}
    />
  );
  if (rounds.isPending) return <Screen header={header}><LoadingState /></Screen>;
  if (rounds.isError) return <Screen header={header}><ErrorState error={rounds.error} onRetry={rounds.refetch} /></Screen>;

  const all = rounds.data;
  const current = all.filter(r => r.status !== 'upcoming').length;
  const progress = all.length ? current / all.length : 0;
  const firstUpcoming = all.findIndex((r) => r.status === 'upcoming');
  const cut = showAll || firstUpcoming < 0 ? all.length : Math.min(all.length, firstUpcoming + UPCOMING_PREVIEW);
  const hidden = all.slice(cut);

  return (
    <Screen header={header} refreshing={rounds.isRefetching} onRefresh={rounds.refetch}>
      <View style={styles.progress}>
        <ProgressBar value={progress} label={`${Math.round(progress * 100)}% through the league`} />
        <Body weight="bold" size={14}>
          {current} of {all.length}
        </Body>
      </View>
      {all.slice(0, cut).map((r) => (
        <RoundRow key={r.n} round={r} leagueId={id} isCurrent={r.n === current} memberCount={league.data?.members.length} />
      ))}
      {hidden.length ? (
        <Button
          variant="secondary"
          title={`${plural(hidden.length, 'more round')}, through ${monthDay(hidden[hidden.length - 1].startsAt)}`}
          onPress={() => setShowAll(true)}
        />
      ) : null}
    </Screen>
  );
}

function RoundRow({
  round: r,
  leagueId,
  isCurrent,
  memberCount,
}: {
  round: RoundSummary;
  leagueId: string;
  isCurrent: boolean;
  memberCount?: number;
}) {
  const me = useMe().data;
  const pill = roundStatusPill[r.status];
  const detail =
    r.status === 'closed'
      ? [r.winner && `${displayName(r.winner, me?.did)} won`, plural(r.checkinCount, 'check-in')].filter(Boolean).join(' · ')
      : r.status === 'voting'
        ? `${plural(r.checkinCount, 'check-in')} · closes ${dayTime(r.votingClosesAt)}`
        : r.status === 'checkin'
          ? `${r.checkinCount}${memberCount ? ` of ${memberCount}` : ''} in · due ${dayTime(r.checkinDueAt)}`
          : `Starts ${shortDate(r.startsAt)}`;
  const upcoming = r.status === 'upcoming';
  return (
    <Card
      style={[styles.row, upcoming && styles.upcoming]}
      onPress={upcoming ? undefined : () => router.push(`/league/${leagueId}/round/${r.n}`)}
      accessibilityLabel={`Week ${r.n}. ${pill.label}. ${detail}`}>
      <Heading size={22} style={styles.num}>
        {r.n}
      </Heading>
      <View style={{ flex: 1, gap: 2 }}>
        <Body weight="bold">
          Week {r.n}
          {isCurrent ? ' · now' : ''}
          {r.theme ? ` · ${r.theme}` : ''}
        </Body>
        <Body size={13} muted>
          {detail}
        </Body>
      </View>
      {upcoming ? (
        <Body size={13} muted>
          Upcoming
        </Body>
      ) : (
        <>
          <Pill label={pill.label} tone={pill.tone} />
          <Chevron />
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  row: { padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  upcoming: { backgroundColor: 'transparent', boxShadow: 'none' },
  num: { width: 28, textAlign: 'center' },
});
