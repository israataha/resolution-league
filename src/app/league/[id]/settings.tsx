import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { TextInput } from 'react-native';

import { validLeagueName } from '../../../../api/src/league-name';
import type { LeagueDetail } from '@/api/contract';
import { useLeague, useRenameLeague, useSetLeagueTarget } from '@/api/hooks';
import { DeleteLeagueControl } from '@/components/DeleteLeagueControl';
import { Button, Card, inputStyle } from '@/components/ui/primitives';
import { ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading } from '@/components/ui/Text';
import { validLeagueTarget } from '@/lib/leagueTarget';
import { brand } from '@/theme/brand';

export default function LeagueSettingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const league = useLeague(id);
  const header = <ScreenHeader title="League settings" subtitle={league.data?.name} />;

  return (
    <Screen header={header}>
      {league.isPending ? <LoadingState /> : league.isError ? <ErrorState error={league.error} onRetry={league.refetch} />
        : league.data.isAdmin ? <AdminSettings key={id} league={league.data} />
        : <Body>Only the league admin can change these settings.</Body>}
    </Screen>
  );
}

function AdminSettings({ league }: { league: LeagueDetail }) {
  const rename = useRenameLeague();
  const [draft, setDraft] = useState<string | null>(null);
  const name = (draft ?? league.name).trim();
  const valid = validLeagueName(name);

  return (
    <>
      <Card style={{ gap: 12 }}>
        <Heading accessibilityRole="header">League name</Heading>
        <TextInput accessibilityLabel="League name" value={draft ?? league.name} editable={!rename.isPending}
          style={inputStyle} onChangeText={text => { rename.reset(); setDraft(text); }} />
        {!valid && <Body accessibilityLiveRegion="polite">Enter a name between 1 and 80 characters.</Body>}
        {rename.error && <Body accessibilityRole="alert" color={brand.deepCoral}>{rename.error.message}</Body>}
        {rename.isSuccess && <Body accessibilityLiveRegion="polite">League name saved.</Body>}
        <Button title="Save name" loading={rename.isPending} disabled={!valid || name === league.name}
          onPress={() => rename.mutate({ id: league.id, name }, { onSuccess: () => setDraft(null) })} />
      </Card>
      {league.mode === 'theme' && <TargetSettings league={league} />}
      <DeleteLeagueControl league={league} />
    </>
  );
}

function TargetSettings({ league }: { league: LeagueDetail }) {
  const update = useSetLeagueTarget();
  const [draft, setDraft] = useState<string | null>(null);
  const target = draft ?? league.sharedGoal ?? '';
  const valid = validLeagueTarget(target);
  return <Card style={{ gap: 12 }}>
    <Heading accessibilityRole="header">League target</Heading>
    <TextInput accessibilityLabel="League target" style={inputStyle} value={target} editable={!update.isPending}
      multiline onChangeText={value => { update.reset(); setDraft(value); }} />
    {!valid && <Body accessibilityLiveRegion="polite">Enter a target of up to 300 characters.</Body>}
    {update.error && <Body accessibilityRole="alert" color={brand.deepCoral}>{update.error.message}</Body>}
    {update.isSuccess && <Body accessibilityLiveRegion="polite">League target saved.</Body>}
    <Button title="Save league target" loading={update.isPending} disabled={!valid || target.trim() === league.sharedGoal}
      onPress={() => update.mutate({ id: league.id, sharedGoal: target.trim() }, { onSuccess: () => setDraft(null) })} />
  </Card>;
}
