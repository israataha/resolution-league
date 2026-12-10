import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import type { LeagueDetail } from '@/api/contract';
import { useDeleteLeague } from '@/api/hooks';
import { Button, Card } from '@/components/ui/primitives';
import { Body, Heading } from '@/components/ui/Text';
import { brand } from '@/theme/brand';

export function DeleteLeagueControl({ league }: { league: LeagueDetail }) {
  const [confirming, setConfirming] = useState(false);
  const deletion = useDeleteLeague();

  if (!league.isAdmin) return null;
  if (!confirming) {
    return <Button style={Platform.OS === 'web' && { alignSelf: 'flex-start' }} variant="secondary" title="Delete league" onPress={() => setConfirming(true)} />;
  }
  return (
    <Card style={{ padding: 20, gap: 12 }}>
      <Heading accessibilityRole="header">Delete {league.name}?</Heading>
      <Body>This permanently removes the league for every member. This action cannot be undone.</Body>
      {deletion.error && <Body accessibilityRole="alert" color={brand.deepCoral}>{deletion.error.message}</Body>}
      <View style={{ gap: 8, ...(Platform.OS === 'web' && { flexDirection: 'row', flexWrap: 'wrap' }) }}>
        <Button title="Cancel" variant="secondary" disabled={deletion.isPending} onPress={() => {
          deletion.reset();
          setConfirming(false);
        }} />
        <Button title="Permanently delete league" loading={deletion.isPending} onPress={() => {
          deletion.mutate(league.id, { onSuccess: () => router.replace('/') });
        }} />
      </View>
    </Card>
  );
}
