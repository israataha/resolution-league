import { openGoalPlan } from '@/components/LeagueGoalPlan';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ApiRequestError } from '@/api/client';
import { useInvite, useJoinByInvite, useMyLeagues } from '@/api/hooks';
import { useSession } from '@/auth/session';
import { Icon } from '@/components/icons/Icon';
import { Avatar, AvatarStack, displayName } from '@/components/ui/Avatar';
import { IconTile, leagueIconName } from '@/components/ui/LeagueIcon';
import { Button, Card, Pill } from '@/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading } from '@/components/ui/Text';
import { durationLabel, plural, shortDate } from '@/lib/format';
import { brand, pillTones } from '@/theme/brand';

export default function InviteScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { actor } = useSession();
  const memberships = useMyLeagues(!!actor);
  const invite = useInvite(code);
  const join = useJoinByInvite();
  const header = <ScreenHeader title="League invitation" back="close" />;
  if (invite.isPending) return <Screen header={header}><LoadingState /><Body muted accessibilityLiveRegion="polite">Loading your invitation…</Body></Screen>;
  if (invite.isError) {
    const unavailable = invite.error instanceof ApiRequestError && [404, 410].includes(invite.error.status);
    return <Screen header={header}>{unavailable ? (
      <EmptyState icon="link" title="This invite is unavailable" message="Ask the person who invited you for a fresh link." />
    ) : <ErrorState error={invite.error} onRetry={invite.refetch} />}</Screen>;
  }

  const { league, invitedBy } = invite.data;
  const alreadyMember = !!actor && (memberships.data?.some(member => member.id === league.id) ||
    (join.error instanceof ApiRequestError && join.error.body.error === 'conflict'));
  const openLeague = () => router.replace(`/league/${league.id}`);
  function accept() {
    if (alreadyMember) return openLeague();
    if (!actor) return router.push({ pathname: '/sign-in', params: { next: `/invite/${code}` } });
    join.mutate(code, { onSuccess: r => openGoalPlan(r.leagueId, true) });
  }

  return (
    <Screen header={header} footer={
      <View style={styles.footer}>
        {join.isError && !alreadyMember && <Body accessibilityLiveRegion="polite" color={brand.deepCoral}>{join.error.message}</Body>}
        <Button title={alreadyMember ? 'Open my league' : actor ? 'Join league' : 'Sign in to join'} onPress={accept} loading={join.isPending} />
      </View>
    }>
      <View style={styles.hero}>
        <View style={styles.badges}>
          <IconTile name={leagueIconName(league)} size={58} />
          <Pill label={league.visibility === 'inviteOnly' ? 'Invite only' : 'Open league'} tone="neutral" />
        </View>
        <Heading accessibilityRole="header" size={36}>{league.name}</Heading>
        <View style={styles.row}>
          <Avatar actor={invitedBy} size={34} />
          <Body style={styles.flex} weight="medium">{displayName(invitedBy)} invited you</Body>
        </View>
      </View>
      <Card style={styles.details}>
        <View style={styles.row}>
          <Icon name="calendar" size={28} />
          <View style={styles.flex}>
            <Body weight="bold">{durationLabel[league.duration]} · {plural(league.roundCount, 'weekly round')}</Body>
            <Body muted size={14}>Starts {shortDate(league.startsAt)}</Body>
          </View>
        </View>
        <View style={styles.divider} />
        <View style={styles.row}>
          <AvatarStack actors={league.members} max={4} />
          <Body style={styles.flex} weight="medium">{plural(league.memberCount, 'member')}</Body>
        </View>
      </Card>
      {alreadyMember ? <Body weight="bold">You’re already a member.</Body> :
        <Body muted>{league.mode === 'theme' && league.theme ? (league.sharedGoal ?? league.theme.sharedGoal) : 'Set your own goal.'} Check in each week and vote with your league.</Body>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: pillTones.coral.bg, borderColor: brand.peach, borderWidth: 1.5, borderRadius: 24, padding: 20, gap: 16 },
  badges: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  details: { gap: 16 },
  divider: { height: 1, backgroundColor: brand.stone },
  footer: { gap: 8 },
});
