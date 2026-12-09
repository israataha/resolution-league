import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import { Icon } from '@/components/icons/Icon';
import { ProofImage } from '@/components/ProofImage';
import { Card, Pill } from '@/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading, Label } from '@/components/ui/Text';
import { monthDay, periodLabel } from '@/lib/format';

const moodLabel = { onTrack: 'On track', mixed: 'Mixed', offTrack: 'Off track' } as const;

/** Goal history: the goal, what it replaced, and its check-ins. Not in the designs yet; kept simple. */
export default function GoalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ['goal', id], queryFn: () => api.goal(id) });

  const header = <ScreenHeader title="Goal" />;
  if (q.isPending) return <Screen header={header}><LoadingState /></Screen>;
  if (q.isError) return <Screen header={header}><ErrorState error={q.error} onRetry={q.refetch} /></Screen>;

  const { goal, history, checkins } = q.data;
  return (
    <Screen header={<ScreenHeader title="Goal" subtitle={goal.league?.name ?? 'Private · only you'} />} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <Card style={styles.card}>
        <Label>
          {periodLabel[goal.period]} goal · since {monthDay(goal.startsAt)}
        </Label>
        <Heading size={22}>{goal.text}</Heading>
        {goal.parent ? (
          <Body size={13} muted>
            Part of: {goal.parent.text}
          </Body>
        ) : null}
        {goal.private ? (
          <View style={styles.row}>
            <Icon name="lock" size={16} />
            <Body size={13} muted>
              Only you can see this goal
            </Body>
          </View>
        ) : null}
      </Card>

      <Heading accessibilityRole="header" style={{ marginTop: 8 }}>
        Check-ins
      </Heading>
      {checkins.length === 0 ? (
        <EmptyState art="none" icon="check-in" title="No check-ins yet" />
      ) : (
        checkins.map((c) => (
          <Card key={c.id} style={styles.card}>
            <View style={styles.row}>
              <Body weight="bold" style={{ flex: 1 }}>
                {c.round ? `Week ${c.round}` : periodLabel[c.period]} · {monthDay(c.createdAt)}
              </Body>
              {c.mood ? <Pill label={moodLabel[c.mood]} tone={c.mood === 'onTrack' ? 'ok' : c.mood === 'mixed' ? 'gold' : 'neutral'} /> : null}
            </View>
            {c.text ? <Body size={14}>{c.text}</Body> : null}
            {c.images.length ? (
              <View style={styles.row}>
                {c.images.map((u) => (
                  <ProofImage key={u} uri={u} size={72} />
                ))}
              </View>
            ) : null}
          </Card>
        ))
      )}

      {history.length ? (
        <>
          <Heading accessibilityRole="header" style={{ marginTop: 8 }}>
            Earlier versions
          </Heading>
          {history.map((g) => (
            <Card key={g.id} style={styles.card}>
              <Body weight="bold">{g.text}</Body>
              <Body size={13} muted>
                {monthDay(g.startsAt)}
                {g.endsAt ? ` to ${monthDay(g.endsAt)}` : ''}
              </Body>
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
});
