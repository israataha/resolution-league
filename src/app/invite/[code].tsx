import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ApiRequestError } from '@/api/client';
import { useInvite, useJoinByInvite } from '@/api/hooks';
import { useSession } from '@/api/session-context';
import { Icon, type IconName } from '@/components/icons/Icon';
import { AvatarStack, displayName } from '@/components/ui/Avatar';
import { IconTile, leagueIconName } from '@/components/ui/LeagueIcon';
import { Button, Card, Pill } from '@/components/ui/primitives';
import { ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading } from '@/components/ui/Text';
import { durationLabel, plural, shortDate } from '@/lib/format';
import { brand } from '@/theme/brand';

export default function InviteScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { token } = useSession();
  const invite = useInvite(code);
  const join = useJoinByInvite();

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const header = <ScreenHeader title="" back="close" />;
  if (invite.isPending) return <Screen header={header}><LoadingState /></Screen>;
  if (invite.isError) return <Screen header={header}><ErrorState error={invite.error} onRetry={invite.refetch} /></Screen>;

  const { league: l, invitedBy } = invite.data;
  const period = durationLabel[l.duration].toLowerCase();
  const alreadyMember = join.error instanceof ApiRequestError && join.error.body.error === 'conflict';

  function accept() {
    // Invite links can be opened signed out: sign in first, then come back here.
    if (!token) return router.push({ pathname: '/sign-in', params: { next: `/invite/${code}` } });
    join.mutate(code, {
      onSuccess: (r) => router.replace(`/league/${r.leagueId}`),
    });
  }

  const steps: { icon: IconName; text: string }[] = [
    { icon: 'plan', text: l.mode === 'theme' && l.theme ? `Share the goal: ${l.theme.sharedGoal}` : `Set your own goal for the ${period}` },
    { icon: 'camera', text: 'Check in every week with a photo or a link' },
    { icon: 'vote', text: 'Vote 1st, 2nd and 3rd on everyone else' },
  ];

  return (
    <Screen
      header={header}
      footer={
        <View style={{ gap: 10 }}>
          {join.isError && !alreadyMember ? (
            <Body size={14} weight="medium" color={brand.deepCoral}>
              {join.error.message}
            </Body>
          ) : null}
          {alreadyMember ? (
            <Button title="You're in. Open the league" onPress={() => router.replace(`/league/${l.id}`)} />
          ) : (
            <Button
              title={token ? (l.mode === 'ownGoals' ? 'Join and set my goal' : 'Join league') : 'Sign in to join'}
              onPress={accept}
              loading={join.isPending}
            />
          )}
          <Button title="Not now" variant="secondary" onPress={close} />
        </View>
      }>
      <View style={styles.hero}>
        <IconTile name={leagueIconName(l)} size={88} />
        <Body muted>{displayName(invitedBy)} invited you to join</Body>
        <Heading size={32} style={styles.center}>
          {l.name}
        </Heading>
        <View style={styles.pills}>
          <Pill label={durationLabel[l.duration]} />
          <Pill label={l.mode === 'theme' && l.theme ? `${l.theme.name} theme` : 'Own goals'} />
          <Pill label={l.visibility === 'inviteOnly' ? 'Invite only' : 'Open'} tone="neutral" />
        </View>
      </View>

      <Card style={styles.card}>
        <View style={styles.row}>
          <AvatarStack actors={l.members} max={4} size={30} />
          <Body muted>{plural(l.memberCount, 'member')}</Body>
        </View>
        {steps.map((s) => (
          <View key={s.icon} style={styles.row}>
            <Icon name={s.icon} size={30} />
            <Body weight="medium" style={{ flex: 1 }}>
              {s.text}
            </Body>
          </View>
        ))}
        <View style={styles.divider} />
        <View style={styles.row}>
          <Body muted>Starts</Body>
          <Body weight="bold" style={{ flex: 1, textAlign: 'right' }}>
            {shortDate(l.startsAt)} · {plural(l.roundCount, 'weekly round')}
          </Body>
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 8, paddingBottom: 8 },
  center: { textAlign: 'center' },
  pills: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'center' },
  card: { padding: 16, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  divider: { height: 1, backgroundColor: brand.stone },
});
