import { CardGrid } from '@/components/web/CardGrid';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ApiRequestError } from '@/api/client';
import type { Ballot, Checkin } from '@/api/contract';
import { useRound, useVote } from '@/api/hooks';
import { Icon } from '@/components/icons/Icon';
import { ProofImage } from '@/components/ProofImage';
import { Avatar, displayName } from '@/components/ui/Avatar';
import { Button, Card } from '@/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body } from '@/components/ui/Text';
import { dayTime } from '@/lib/format';
import { brand } from '@/theme/brand';

type Place = keyof Ballot;
const places: { key: Place; label: string }[] = [
  { key: 'first', label: '1st' },
  { key: 'second', label: '2nd' },
  { key: 'third', label: '3rd' },
];

export default function VoteScreen() {
  const { id, n } = useLocalSearchParams<{ id: string; n: string }>();
  const round = useRound(id, Number(n));
  const vote = useVote();
  const [picks, setPicks] = useState<Partial<Ballot>>({});
  const [error, setError] = useState<string | null>(null);

  const header = (
    <ScreenHeader
      title={`Vote: Week ${n}`}
      subtitle={round.data ? `${round.data.league.name} · closes ${dayTime(round.data.votingClosesAt)}` : undefined}
    />
  );
  if (round.isPending) return <Screen header={header}><LoadingState /></Screen>;
  if (round.isError) return <Screen header={header}><ErrorState error={round.error} onRetry={round.refetch} /></Screen>;

  const r = round.data;
  const entries = r.checkins.filter((c) => !c.isMine);

  if (r.myVote) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="vote"
          title="Your vote is in"
          message={`Votes stay hidden until voting closes ${dayTime(r.votingClosesAt)}.`}
          action={<Button title="See the round" variant="secondary" onPress={() => router.replace(`/league/${id}/round/${n}`)} />}
        />
      </Screen>
    );
  }
  if (r.status !== 'voting') {
    return (
      <Screen header={header}>
        <EmptyState
          icon="lock"
          title={r.status === 'closed' ? 'Voting has closed' : "Voting hasn't opened yet"}
          message={r.status === 'closed' ? undefined : `Voting opens ${dayTime(r.votingOpensAt)}.`}
          action={<Button title="See the round" variant="secondary" onPress={() => router.replace(`/league/${id}/round/${n}`)} />}
        />
      </Screen>
    );
  }
  if (entries.length < 3) {
    return (
      <Screen header={header}>
        <EmptyState icon="vote" title="Not enough check-ins to vote on" message="Voting needs at least three check-ins from other people." />
      </Screen>
    );
  }

  /** Give a place to one check-in; it moves off whoever had it, and the check-in gives up its old place. */
  function pick(checkinId: string, place: Place) {
    setPicks((prev) => {
      const next = { ...prev };
      for (const p of places) if (next[p.key] === checkinId) delete next[p.key];
      if (prev[place] !== checkinId) next[place] = checkinId;
      return next;
    });
  }

  const complete = !!(picks.first && picks.second && picks.third);
  function submit() {
    if (!complete) return;
    setError(null);
    vote.mutate(
      { leagueId: id, n: Number(n), ballot: picks as Ballot },
      {
        onSuccess: () => router.back(),
        onError: (e) => setError(e instanceof ApiRequestError ? e.body.message : e.message),
      },
    );
  }

  return (
    <Screen
      header={header}
      footer={
        <>
          {error ? (
            <Body size={14} weight="medium" color={brand.deepCoral} style={{ marginBottom: 8 }}>
              {error}
            </Body>
          ) : null}
          <Button title={complete ? 'Submit vote' : 'Pick your 1st, 2nd and 3rd'} onPress={submit} disabled={!complete} loading={vote.isPending} />
        </>
      }>
      <View style={styles.note}>
        <Icon name="lock" size={22} />
        <Body size={14} weight="medium" style={{ flex: 1 }}>
          Pick your 1st, 2nd and 3rd. Votes stay hidden until voting closes.
        </Body>
      </View>
      <CardGrid>{entries.map((c) => (
        <Entry key={c.id} checkin={c} picks={picks} onPick={(p) => pick(c.id, p)} />
      ))}</CardGrid>
    </Screen>
  );
}

function Entry({ checkin: c, picks, onPick }: { checkin: Checkin; picks: Partial<Ballot>; onPick: (p: Place) => void }) {
  const name = displayName(c.author);
  return (
    <Card style={styles.entry}>
      <View style={styles.entryTop}>
        <Avatar actor={c.author} size={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <Body weight="bold">
            {name} · <Body muted>{c.goal.text}</Body>
          </Body>
          {c.text ? <Body size={14}>{c.text}</Body> : null}
          {c.links.map((l) => (
            <Body key={l} size={13} color={brand.deepCoral} numberOfLines={1}>
              {l}
            </Body>
          ))}
        </View>
        {c.images[0] ? <ProofImage uri={c.images[0]} size={64} /> : c.links.length ? <Icon name="link" size={28} /> : null}
      </View>
      <View style={styles.places} accessibilityRole="radiogroup" accessibilityLabel={`Place for ${name}`}>
        {places.map((p) => {
          const on = picks[p.key] === c.id;
          return (
            <Pressable
              key={p.key}
              onPress={() => onPick(p.key)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${p.label} place`}
              style={[styles.place, on && styles.placeOn]}>
              <Body weight="bold" size={14} color={on ? brand.white : brand.ink}>
                {p.label}
              </Body>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  note: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FDF0CC', borderRadius: 16, padding: 12 },
  entry: { padding: 14, gap: 12 },
  entryTop: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  places: { flexDirection: 'row', gap: 8 },
  place: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: brand.stone,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: brand.cream,
  },
  placeOn: { backgroundColor: brand.deepCoral, borderColor: brand.deepCoral },
});
