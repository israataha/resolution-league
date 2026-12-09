import { CardGrid } from '@/components/web/CardGrid';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Goal, GoalsViewItem, Period } from '@/api/contract';
import { useMyGoals } from '@/api/hooks';
import { Icon } from '@/components/icons/Icon';
import { Chevron } from '@/components/LeagueRows';
import { IconTile, iconForCategory } from '@/components/ui/LeagueIcon';
import { Button, Card, IconButton, Pill, Segmented } from '@/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui/Screen';
import { Body, Heading, Label } from '@/components/ui/Text';
import { dateRange, dayTime } from '@/lib/format';

const periods: { value: Period; label: string }[] = [
  { value: 'weekly', label: 'Week' },
  { value: 'monthly', label: 'Month' },
  { value: 'quarterly', label: 'Quarter' },
  { value: 'annual', label: 'Year' },
];
const rangeLead: Record<Period, string> = { weekly: 'This week', monthly: 'This month', quarterly: 'This quarter', annual: 'This year' };

export default function GoalsScreen() {
  const [period, setPeriod] = useState<Period>('weekly');
  const goals = useMyGoals(period);
  const d = goals.data;

  return (
    <Screen
      header={
        <View style={styles.header}>
          <Heading size={28} accessibilityRole="header">
            Goals
          </Heading>
          <IconButton icon="plus" filled label="Add a goal" onPress={() => router.push({ pathname: '/new-goal', params: { period } })} />
        </View>
      }
      refreshing={goals.isRefetching}
      onRefresh={goals.refetch}>
      <Segmented label="Goal period" options={periods} value={period} onChange={setPeriod} />
      {d ? (
        <Body size={14} muted>
          {rangeLead[period]} · {dateRange(d.range.start, d.range.end)}
        </Body>
      ) : null}

      {goals.isPending ? (
        <LoadingState />
      ) : goals.isError ? (
        <ErrorState error={goals.error} onRetry={goals.refetch} />
      ) : (
        <>
          <CardGrid>{d!.goals.map((item) => (
            <LeagueGoalCard key={item.goal.id} item={item} period={period} />
          ))}</CardGrid>
          {d!.goals.length === 0 && d!.private.length === 0 ? (
            <EmptyState
              title={`No ${periods.find((p) => p.value === period)!.label.toLowerCase()} goals yet`}
              message="Goals in a league are shared with its members. Private goals are only for you."
              action={<Button title="Add a goal" onPress={() => router.push({ pathname: '/new-goal', params: { period } })} />}
            />
          ) : null}
          {d!.private.length ? (
            <>
              <View style={styles.privateLabel}>
                <Icon name="lock" size={16} />
                <Label>Private · only you</Label>
              </View>
              {d!.private.map((g) => (
                <PrivateGoalRow key={g.id} goal={g} />
              ))}
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

function LeagueGoalCard({ item, period }: { item: GoalsViewItem; period: Period }) {
  const { goal, league, cta } = item;
  return (
    <Card style={styles.card} onPress={() => router.push(`/goal/${goal.id}`)} accessibilityLabel={`${goal.text}, ${league.name}`}>
      <View style={styles.cardTop}>
        <IconTile name={iconForCategory(goal.category)} size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <Label>
            {league.name}
            {period === 'weekly' ? ` · week ${league.round.n}` : ''}
          </Label>
          <Heading size={18}>{goal.text}</Heading>
          {goal.parent ? (
            <Body size={13} muted>
              Part of: {goal.parent.text}
            </Body>
          ) : null}
        </View>
      </View>
      {cta ? (
        <>
          <Button title="Do weekly check-in" onPress={() => router.push(`/league/${cta.leagueId}/round/${cta.round}/check-in`)} />
          <Body size={13} muted style={styles.center}>
            Due {dayTime(cta.dueAt)}
          </Body>
        </>
      ) : item.checkedIn ? (
        <Pill label="Checked in this week" tone="ok" />
      ) : null}
    </Card>
  );
}

function PrivateGoalRow({ goal }: { goal: Goal }) {
  return (
    <Card style={styles.private} onPress={() => router.push(`/goal/${goal.id}`)} accessibilityLabel={`Private goal: ${goal.text}`}>
      <IconTile name={iconForCategory(goal.category)} size={40} />
      <Body weight="bold" style={{ flex: 1 }}>
        {goal.text}
      </Body>
      <Chevron />
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
  card: { padding: 14, gap: 12 },
  cardTop: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  center: { textAlign: 'center' },
  privateLabel: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  private: { padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
});
