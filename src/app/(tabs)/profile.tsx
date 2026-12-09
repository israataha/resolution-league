import { router } from 'expo-router';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import type { Award, ProfileResponse } from '@/api/contract';
import { useProfile } from '@/api/hooks';
import { useSession } from '@/auth/session';
import { Icon } from '@/components/icons/Icon';
import { Avatar, displayName } from '@/components/ui/Avatar';
import { IconTile, leagueIconName } from '@/components/ui/LeagueIcon';
import { Button, Card } from '@/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui/Screen';
import { Body, Heading } from '@/components/ui/Text';
import { ordinal } from '@/lib/format';

export default function ProfileScreen() {
  const { actor, signOut } = useSession();
  const profile = useProfile(actor?.did);

  const confirmSignOut = () => {
    if (Platform.OS === 'web') return void signOut();
    Alert.alert('Sign out?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => signOut() },
    ]);
  };

  if (profile.error) return <Screen><ErrorState error={profile.error} onRetry={profile.refetch} /></Screen>;
  if (!profile.data) return <Screen><LoadingState /></Screen>;

  const p = profile.data;
  return (
    <Screen refreshing={profile.isRefetching} onRefresh={profile.refetch}>
      <View style={styles.header}>
        <Avatar actor={p.actor} size={96} />
        <Heading size={28} accessibilityRole="header">
          {displayName(p.actor)}
        </Heading>
        <Body muted>
          @{p.actor.handle}
          {p.actor.pronouns ? ` · ${p.actor.pronouns}` : ''}
        </Body>
        {p.actor.description ? <Body style={styles.bio}>{p.actor.description}</Body> : null}
      </View>

      <Heading accessibilityRole="header">Awards</Heading>
      {p.awards.length ? (
        <View style={styles.awards}>
          {p.awards.map((a) => (
            <AwardCard key={a.id} award={a} />
          ))}
        </View>
      ) : (
        <EmptyState art="none" icon="sprout" title="No awards yet" message="League admins hand out awards at the end of a league." />
      )}

      <Heading accessibilityRole="header" style={{ marginTop: 8 }}>
        Leagues
      </Heading>
      {p.leagues.length ? (
        p.leagues.map((l) => <LeagueRow key={l.id} league={l} />)
      ) : (
        <EmptyState art="none" icon="mountain-flag" title="No leagues yet" />
      )}

      <Button title="Sign out" variant="secondary" onPress={confirmSignOut} style={{ marginTop: 16 }} />
    </Screen>
  );
}

function AwardCard({ award }: { award: Award }) {
  const when = new Date(award.awardedAt).toLocaleDateString(undefined, { month: 'short' });
  return (
    <Card style={styles.award}>
      <Icon name="medal" size={48} />
      <Body weight="bold" style={styles.center}>
        {award.title}
      </Body>
      <Body size={13} muted style={styles.center}>
        {award.league.name} · {when}
      </Body>
    </Card>
  );
}

function LeagueRow({ league: l }: { league: ProfileResponse['leagues'][number] }) {
  const status =
    l.status === 'finished'
      ? `Finished${l.finalRank ? ` · ${ordinal(l.finalRank)}` : ''}`
      : l.round
        ? `Week ${l.round.n} of ${l.round.of}`
        : 'Active';
  return (
    <Card style={styles.league} onPress={() => router.push(`/league/${l.id}`)} accessibilityLabel={`${l.name}. ${status}`}>
      <IconTile name={leagueIconName(l)} size={44} />
      <Body weight="bold" style={{ flex: 1 }}>
        {l.name}
      </Body>
      <Body size={13} muted>
        {status}
      </Body>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', gap: 6, paddingVertical: 16 },
  awards: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  award: { flexBasis: '47%', flexGrow: 1, padding: 14, alignItems: 'center', gap: 6 },
  center: { textAlign: 'center' },
  bio: { textAlign: 'center', maxWidth: 320, marginTop: 4 },
  league: { padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
});
