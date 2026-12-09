import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { useCreateAward, useLeague } from '@/api/hooks';
import { displayName } from '@/components/ui/Avatar';
import { Button, Card, inputStyle } from '@/components/ui/primitives';
import { ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading, Label } from '@/components/ui/Text';
import { brand } from '@/theme/brand';

const ideas = [
  { title: 'Teammate cheerleader', description: 'Made time to celebrate someone else’s progress.' },
  { title: 'Creative problem solver', description: 'Found a new way to keep going when plans changed.' },
  { title: 'Small wins champion', description: 'Showed how small steps add up over time.' },
];

export default function GiveAwardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const league = useLeague(id);
  const award = useCreateAward();
  const [recipient, setRecipient] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const submitting = useRef(false);
  const header = <ScreenHeader title="Give an award" subtitle={league.data?.name} />;

  if (league.isPending) return <Screen header={header}><LoadingState /></Screen>;
  if (league.isError) return <Screen header={header}><ErrorState error={league.error} onRetry={league.refetch} /></Screen>;
  if (!league.data.isAdmin) return <Screen header={header}><Body>Only the league admin can give awards.</Body></Screen>;
  if (award.isSuccess) {
    return (
      <Screen header={header}>
        <Card style={styles.panel}>
          <Heading accessibilityRole="header">Award given</Heading>
          <Body accessibilityLiveRegion="polite">{displayName(award.data.subject)} received “{award.data.title}”.</Body>
          {award.data.description ? <Body muted>{award.data.description}</Body> : null}
        </Card>
      </Screen>
    );
  }

  const member = league.data.members.find(m => m.actor.did === recipient);
  const canSubmit = !!member && !!title.trim();

  function giveAward() {
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    award.mutate(
      { leagueId: id, input: { subjectDid: recipient, title: title.trim(), description: description.trim() || undefined } },
      { onSettled: () => { submitting.current = false; } },
    );
  }

  return (
    <Screen header={header}>
      <Label>Recipient</Label>
      <View style={styles.choices}>
        {league.data.members.map(({ actor }) => (
          <Pressable
            key={actor.did}
            accessibilityRole="radio"
            accessibilityState={{ checked: recipient === actor.did }}
            disabled={award.isPending}
            onPress={() => setRecipient(actor.did)}
            style={[styles.choice, recipient === actor.did && styles.selected]}>
            <Body weight="bold">{displayName(actor)}</Body>
            <Body size={12} muted>@{actor.handle}</Body>
          </Pressable>
        ))}
      </View>
      <Label>Start with an idea (optional)</Label>
      <View style={styles.choices}>
        {ideas.map(idea => (
          <Button key={idea.title} variant="secondary" title={idea.title} disabled={award.isPending} onPress={() => {
            setTitle(idea.title);
            setDescription(idea.description);
          }} />
        ))}
      </View>
      <Label>Award title</Label>
      <TextInput accessibilityLabel="Award title" placeholder="Name the award" value={title} onChangeText={setTitle} editable={!award.isPending} style={inputStyle} />
      <Label>Description (optional)</Label>
      <TextInput accessibilityLabel="Award description" placeholder="What did they do?" multiline textAlignVertical="top" value={description}
        onChangeText={setDescription} editable={!award.isPending} style={[inputStyle, styles.description]} />
      {award.isError ? <Body color={brand.deepCoral} accessibilityLiveRegion="polite">{award.error.message}</Body> : null}
      <Button title={member ? `Give award to ${displayName(member.actor)}` : 'Give award'} icon="medal" disabled={!canSubmit}
        loading={award.isPending} onPress={giveAward} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 18, gap: 8 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1.5, borderColor: brand.stone, backgroundColor: brand.white },
  selected: { borderColor: brand.deepCoral, backgroundColor: brand.cream },
  description: { minHeight: 92, paddingTop: 12 },
});
