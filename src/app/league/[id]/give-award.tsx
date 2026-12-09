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
  { title: 'Most likely to ghost', description: 'We have reason to believe you were here. The check-in log remains inconclusive.' },
  { title: 'Deadline photo finish', description: 'Slid a check-in under the door with seconds to spare.' },
  { title: 'Comeback of the season', description: 'Came back after a missed week and gave everyone else permission to do the same.' },
  { title: 'Best supporting screenshot', description: 'Brought exactly the right picture to prove the point.' },
  { title: 'Captain Consistent', description: 'Kept showing up, even on the weeks nobody felt like it.' },
  { title: 'Side quest specialist', description: 'Took a detour and came back with a story worth the trip.' },
  { title: 'Most honest check-in', description: 'Told us how the week really went and made it easier to tell the truth about ours.' },
  { title: 'The plot thickens', description: 'Left the league waiting for the next installment of a weekly update.' },
  { title: 'Best use of a lunch break', description: 'Found time for a goal somewhere between the sandwich and the next meeting.' },
  { title: 'Keeper of receipts', description: 'Had the link, the photo, and probably a backup copy.' },
  { title: 'The early bird', description: 'Had a check-in on the board before the rest of us found our coffee.' },
  { title: 'Best Plan B', description: 'When the original plan fell apart, made a smaller one that actually worked.' },
  { title: 'Hype squad of one', description: 'Somehow brought an entire cheering section to a league of friends.' },
  { title: 'Personal best', description: 'Did something this month that past-you would have found hard to believe.' },
  { title: 'Most improved', description: 'Look back at week one. Look at you now.' },
  { title: 'The running joke', description: 'Started the joke that kept turning up in everyone’s check-ins.' },
  { title: 'Photo of the season', description: 'Posted the one photo everyone still talks about.' },
  { title: 'Champion of trying again', description: 'Made another attempt after a wobble and took the rest of us along.' },
];

export default function GiveAwardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const league = useLeague(id);
  const award = useCreateAward();
  const [recipient, setRecipient] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [showAllIdeas, setShowAllIdeas] = useState(false);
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
        {(showAllIdeas ? ideas : ideas.slice(0, 4)).map(idea => (
          <Button key={idea.title} variant="secondary" title={idea.title} disabled={award.isPending} onPress={() => {
            setTitle(idea.title);
            setDescription(idea.description);
          }} />
        ))}
      </View>
      <Button title={showAllIdeas ? 'Show fewer ideas' : `Show ${ideas.length - 4} more ideas`} variant="secondary" onPress={() => setShowAllIdeas(!showAllIdeas)} />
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
