import { openGoalPlan } from '@/components/LeagueGoalPlan';
import { router } from 'expo-router';
import { Alert, StyleSheet, View } from 'react-native';

import { useJoin } from '@/api/hooks';
import type { Actor, LeagueSummary, OpenLeague } from '@/api/contract';
import { Icon } from '@/components/icons/Icon';
import { AvatarStack } from '@/components/ui/Avatar';
import { IconTile, leagueIconName } from '@/components/ui/LeagueIcon';
import { Card, IconButton, Pill } from '@/components/ui/primitives';
import { Body, Heading } from '@/components/ui/Text';
import { ctaPill, durationLabel, monthDay, plural, weekLabel } from '@/lib/format';

/** A league you're in: name, week, members and what to do next. */
export function MyLeagueCard({ league }: { league: LeagueSummary }) {
  const pill = ctaPill(league.cta, league.round);
  const go = () =>
    league.cta === 'vote'
      ? router.push(`/league/${league.id}/round/${league.round.n}/vote`)
      : router.push(`/league/${league.id}`);
  return (
    <Card onPress={go} accessibilityLabel={`${league.name}. ${pill.label}`} style={styles.row}>
      <IconTile name={leagueIconName(league)} />
      <View style={styles.body}>
        <Heading size={19}>{league.name}</Heading>
        <Body size={13} weight="medium" muted>
          {durationLabel[league.duration]} · {weekLabel(league.round)}
        </Body>
        <Body size={13} muted>
          {plural(league.memberCount, 'member')}
        </Body>
        <View style={{ marginTop: 4 }}>
          <Pill label={pill.label} tone={pill.tone} />
        </View>
      </View>
      <Chevron />
    </Card>
  );
}

/** An open league anyone can join, with a + button. */
export function OpenLeagueCard({
  league,
  members,
  compact,
}: {
  league: OpenLeague;
  members?: Actor[];
  compact?: boolean;
}) {
  const join = useJoin();
  const subtitle = [
    durationLabel[league.duration],
    league.theme ? `${league.theme.name} theme` : 'own goals',
    compact ? `starts ${monthDay(league.startsAt)}` : monthDay(league.startsAt),
  ].join(' · ');
  return (
    <Card style={[styles.row, compact && styles.compact]}>
      <IconTile name={leagueIconName(league)} size={compact ? 48 : 56} />
      <View style={styles.body}>
        <Heading size={compact ? 17 : 18}>{league.name}</Heading>
        <Body size={13} muted>
          {subtitle}
        </Body>
        <View style={styles.members}>
          {members?.length ? <AvatarStack actors={members} /> : null}
          <Body size={13} muted>
            {plural(league.memberCount, 'member')}
          </Body>
        </View>
      </View>
      <IconButton
        icon="plus"
        filled
        label={`Join ${league.name}`}
        onPress={() =>
          join.mutate(league.id, {
            onSuccess: (r) => openGoalPlan(r.leagueId),
            onError: (e) => Alert.alert("Couldn't join", e.message),
          })
        }
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { padding: 14, flexDirection: 'row', alignItems: 'center', gap: 14 },
  compact: { paddingVertical: 12, gap: 12 },
  body: { flex: 1, minWidth: 0, gap: 3 },
  members: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

/** Right-pointing chevron for tappable rows. */
export function Chevron() {
  return (
    <View style={{ transform: [{ rotate: '180deg' }] }}>
      <Icon name="back" size={20} />
    </View>
  );
}
