import { LeagueGoalPlanButton } from '@/components/LeagueGoalPlan';
import { useDesktop } from '@/components/web/useDesktop';
import { LeagueOverview } from '@/components/web/LeagueOverview';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import type { LeagueDetail } from '@/api/contract';
import { useLeague } from '@/api/hooks';
import { useMe } from '@/auth/session';
import { Icon } from '@/components/icons/Icon';
import { Avatar, displayName } from '@/components/ui/Avatar';
import { IconTile, leagueIconName } from '@/components/ui/LeagueIcon';
import { Button, Card, Pill, ProgressBar } from '@/components/ui/primitives';
import { ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading, Label } from '@/components/ui/Text';
import { dayTime, durationLabel, leagueProgress, shortDate, weekLabel } from '@/lib/format';

export default function LeagueScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const league = useLeague(id);
  const desktop = useDesktop();

  if (league.isPending) return <Screen header={<ScreenHeader title="League" />}><LoadingState /></Screen>;
  if (league.isError)
    return (
      <Screen header={<ScreenHeader title="League" />}>
        <ErrorState error={league.error} onRetry={league.refetch} />
      </Screen>
    );

  const l = league.data;
  const content = <>
      <MyWeekCard league={l} />

      {!desktop && <View style={styles.twoUp}>
        <Button title="Rounds" variant="secondary" icon="plan" style={{ flex: 1 }} onPress={() => router.push(`/league/${l.id}/rounds`)} />
        <Button
          title="Standings"
          variant="secondary"
          icon="leaderboard"
          style={{ flex: 1 }}
          onPress={() => router.push(`/league/${l.id}/standings`)}
        />
      </View>}

      <View style={styles.sectionRow}>
        <Heading accessibilityRole="header">This week</Heading>
        <Body size={13} muted>
          {l.submittedCount} of {l.members.length} checked in
        </Body>
      </View>
      <Members league={l} />
      {l.isAdmin ? (
        <Button title="Give an award" icon="medal" variant="secondary" onPress={() => router.push(`/league/${l.id}/give-award`)} />
      ) : null}
      {l.isAdmin && <Button title="League settings" variant="secondary" onPress={() => router.push(`/league/${l.id}/settings`)} />}
  </>;
  const progress = leagueProgress(l.round);
  const kind = l.theme ? `${l.theme.name} theme` : 'Own goals';
  return (
    <Screen
      header={
        <View>
          <ScreenHeader
            title={l.name}
            subtitle={`${durationLabel[l.duration]} · ${kind} · ${weekLabel(l.round)}`}
            leading={<IconTile name={leagueIconName(l)} size={48} />}
          />
          <View style={styles.progress}>
            <ProgressBar value={progress} label={`${Math.round(progress * 100)}% through the league`} />
          </View>
        </View>
      }
      onRefresh={league.refetch}>
      {desktop ? <LeagueOverview id={id} current={l.round.n}>{content}</LeagueOverview> : content}
    </Screen>
  );
}

function MyWeekCard({ league: l }: { league: LeagueDetail }) {
  const goal = l.me.leagueGoal?.text;
  const week = l.me.weeklyGoal?.text;
  return (
    <Card style={styles.card}>
      {l.mode === 'theme' && l.sharedGoal && <View style={styles.goalRow}><Icon name="mountain-flag" size={36} /><View style={{ flex: 1, gap: 2 }}><Label>League target</Label><Body weight="bold">{l.sharedGoal}</Body></View></View>}
      {goal ? (
        <View style={styles.goalRow}>
          <Icon name="mountain-flag" size={36} />
          <View style={{ flex: 1, gap: 2 }}>
            <Label>Your {l.duration === 'annual' ? 'annual' : l.duration === 'quarter' ? 'quarterly' : 'monthly'} goal</Label>
            <Body weight="bold">{goal}</Body>
          </View>
        </View>
      ) : null}
      <View style={styles.goalRow}>
        <Icon name="check-in" size={36} />
        <View style={{ flex: 1, gap: 2 }}>
          <Label>This week</Label>
          <Body weight="bold">{week ?? 'No weekly goal yet'}</Body>
        </View>
      </View>
      {!(l.round.n === l.round.of && l.round.status === 'closed') && <LeagueGoalPlanButton league={l} primary={!week} />}
      <LeagueCta league={l} hasWeeklyGoal={!!week} />
    </Card>
  );
}

function LeagueCta({ league: l, hasWeeklyGoal }: { league: LeagueDetail; hasWeeklyGoal: boolean }) {
  const { cta } = l.me;
  if (l.round.status === 'upcoming') {
    return (
      <Body size={13} muted style={styles.center}>
        Week {l.round.n} starts {shortDate(l.round.startsAt)}
      </Body>
    );
  }
  if (cta === 'checkin') {
    if (!hasWeeklyGoal) return null;
    return (
      <>
        <Button title="Do weekly check-in" onPress={() => router.push(`/league/${l.id}/round/${l.round.n}/check-in`)} />
        <Body size={13} muted style={styles.center}>
          Due {dayTime(l.round.checkinDueAt)} · voting opens right after
        </Body>
      </>
    );
  }
  if (cta === 'vote') {
    return (
      <>
        <Button title="Vote now" icon="vote" onPress={() => router.push(`/league/${l.id}/round/${l.round.n}/vote`)} />
        <Body size={13} muted style={styles.center}>
          Voting closes {dayTime(l.round.votingClosesAt)}
        </Body>
      </>
    );
  }
  return (
    <View style={styles.center}>
      <Pill label="All done this week" tone="ok" />
    </View>
  );
}

function Members({ league: l }: { league: LeagueDetail }) {
  const me = useMe().data;
  return (
    <Card style={styles.members}>
      {l.members.map((m, i) => (
        <View key={m.actor.did} style={[styles.member, i > 0 && styles.divider]}>
          <Avatar actor={m.actor} size={40} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Body weight="bold" numberOfLines={1}>
              {displayName(m.actor, me?.did)}
            </Body>
            {m.weeklyGoal ? (
              <Body size={13} muted numberOfLines={1}>
                {m.weeklyGoal.text}
              </Body>
            ) : null}
          </View>
          {m.submitted ? <Pill label="Checked in" tone="ok" /> : <Pill label="Not yet" tone="neutral" />}
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  progress: { paddingHorizontal: 20, paddingBottom: 8, flexDirection: 'row' },
  card: { padding: 16, gap: 14 },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  center: { textAlign: 'center', alignSelf: 'center' },
  twoUp: { flexDirection: 'row', gap: 10 },
  sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 6 },
  members: { paddingHorizontal: 14, paddingVertical: 4 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: '#F3EEE6' },
});
