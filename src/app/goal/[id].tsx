import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { api } from '@/api/client';
import type { Goal, WeeklyProgress } from '@/api/contract';
import { WeeklyProgressInput, WeeklyProgressSummary } from '@/components/WeeklyProgress';
import { checkinWeekEnding, initialWeeklyProgress } from '@/lib/weeklyProgress';
import { Icon } from '@/components/icons/Icon';
import { ProofImage } from '@/components/ProofImage';
import { Button, Card, inputStyle, Pill } from '@/components/ui/primitives';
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
    <Screen header={<ScreenHeader title="Goal" subtitle={goal.league?.name ?? 'Private · only you'} />} onRefresh={q.refetch}>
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
      {goal.private && goal.isCurrent && goal.period === 'weekly' && <WeeklyCheckin key={id} goal={goal} />}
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
            {c.progress && <WeeklyProgressSummary value={c.progress} />}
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

function WeeklyCheckin({ goal }: { goal: Goal }) {
  const { id } = goal;
  const cache = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [draft, setProgress] = useState<WeeklyProgress>();
  const weekEnding = checkinWeekEnding(new Date());
  const progress = draft ?? initialWeeklyProgress(weekEnding, goal.text, goal.parent?.text);
  const save = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('goalId', id);
      form.append('period', 'weekly');
      form.append('text', text.trim());
      form.append('progress', JSON.stringify(progress));
      return api.privateCheckin(form);
    },
    onSuccess: async () => {
      setText('');
      setProgress(undefined);
      setEditing(false);
      await cache.invalidateQueries({ queryKey: ['goal', id] });
    },
  });
  if (!editing) return <Button title="Check in on this goal" onPress={() => { save.reset(); setEditing(true); }} />;
  return <Card style={styles.card}>
    <WeeklyProgressInput value={progress} weekEnding={weekEnding} onChange={setProgress} />
    <Body weight="bold">How did your week go?</Body>
    <TextInput accessibilityLabel="Weekly reflection" multiline style={inputStyle} value={text} onChangeText={setText} editable={!save.isPending} />
    {save.error && <Body accessibilityRole="alert">{save.error.message}</Body>}
    <Button title="Save private check-in" loading={save.isPending} disabled={save.isPending} onPress={() => save.mutate()} />
    <Button title="Cancel" variant="secondary" disabled={save.isPending} onPress={() => setEditing(false)} />
  </Card>;
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
});
