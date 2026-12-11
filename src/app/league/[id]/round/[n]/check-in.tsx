import { useCheckinFeedback } from '@/components/CheckinFeedback';
import { WebCheckIn } from '@/components/web/WebCheckIn';
import { useDesktop } from '@/components/web/useDesktop';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ApiRequestError, type LocalImage } from '@/api/client';
import type { Mood, WeeklyProgress } from '@/api/contract';
import { useCheckin, useLeague, useRound } from '@/api/hooks';
import { Icon, type IconName } from '@/components/icons/Icon';
import { IconTile, leagueIconName } from '@/components/ui/LeagueIcon';
import { Button, Card, inputStyle } from '@/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading, Label } from '@/components/ui/Text';
import { WeeklyProgressInput } from '@/components/WeeklyProgress';
import { checkinWeekEnding, initialWeeklyProgress } from '@/lib/weeklyProgress';
import { brand } from '@/theme/brand';

const moods: { value: Mood; label: string; icon: IconName }[] = [
  { value: 'onTrack', label: 'On track', icon: 'on-track' },
  { value: 'mixed', label: 'Mixed', icon: 'mixed' },
  { value: 'offTrack', label: 'Off track', icon: 'off-track' },
];

const looksLikeUrl = (s: string) => /^https?:\/\/\S+\.\S+/.test(s.trim());

export default function CheckInScreen() {
  const { id, n } = useLocalSearchParams<{ id: string; n: string }>();
  const desktop = useDesktop();
  const round = Number(n);
  const league = useLeague(id);
  const details = useRound(id, round);
  const checkin = useCheckin();
  const celebrate = useCheckinFeedback();
  const [progressDraft, setProgress] = useState<WeeklyProgress>();
  const [mood, setMood] = useState<Mood | null>(null);
  const [link, setLink] = useState('');
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<LocalImage[]>([]);
  const [error, setError] = useState<string | null>(null);

  const header = (
    <ScreenHeader
      back="close"
      title="Weekly check-in"
      subtitle={league.data ? `${league.data.name} · Week ${round} of ${league.data.round.of}` : undefined}
    />
  );
  if (league.isPending || details.isPending) return <Screen header={header} padTop={false}><LoadingState /></Screen>;
  if (league.isError) return <Screen header={header} padTop={false}><ErrorState error={league.error} onRetry={league.refetch} /></Screen>;

  if (details.isError) return <Screen header={header} padTop={false}><ErrorState error={details.error} onRetry={details.refetch} /></Screen>;

  const submitted = details.data.checkins.some(entry => entry.isMine);
  if (submitted || details.data.status !== 'checkin') {
    const title = submitted ? 'Your check-in is in' : details.data.status === 'upcoming' ? 'Check-ins haven’t opened yet' : 'Check-ins have closed';
    return (
      <Screen header={header} padTop={false}>
        <EmptyState icon="check-in" title={title} action={<Button title="See the round" variant="secondary" onPress={() => router.replace(`/league/${id}/round/${round}`)} />} />
      </Screen>
    );
  }

  const goal = league.data.me.weeklyGoal;
  if (!goal) {
    return (
      <Screen header={header} padTop={false}>
        <EmptyState icon="plan" title="Set a weekly goal first" message="Your check-in is proof of this week's goal." action={<Button title="Set a weekly goal" onPress={() => router.push({ pathname: '/new-goal', params: { leagueId: id, period: 'weekly' } })} />} />
      </Screen>
    );
  }

  async function addPhoto() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, allowsMultipleSelection: true, selectionLimit: 4 });
    if (res.canceled) return;
    const picked = res.assets.map((a, i) => ({
      uri: a.uri,
      name: a.fileName ?? `proof-${Date.now()}-${i}.jpg`,
      file: a.file,
      type: a.mimeType ?? 'image/jpeg',
    }));
    setPhotos((p) => [...p, ...picked].slice(0, 4));
  }

  const linkOk = !link.trim() || looksLikeUrl(link);
  const weekEnding = checkinWeekEnding(new Date(details.data.checkinDueAt));
  const progress = progressDraft ?? initialWeeklyProgress(weekEnding, goal.text, goal.parent?.text, league.data.sharedGoal);
  const progressInput = <WeeklyProgressInput value={progress} weekEnding={weekEnding} onChange={setProgress} />;
  const ready = !!mood && linkOk;

  function submit() {
    if (!mood || !goal) return;
    setError(null);
    checkin.mutate(
      {
        leagueId: id,
        n: round,
        input: { goalId: goal.id, mood, text: text.trim(), links: link.trim() ? [link.trim()] : [], images: photos, progress },
      },
      {
        onSuccess: () => { celebrate(); if (router.canGoBack()) router.back(); else router.replace(`/league/${id}/round/${round}`); },
        onError: (e) => setError(e instanceof ApiRequestError ? e.body.message : e.message),
      },
    );
  }

  if (desktop) return (
    <WebCheckIn league={league.data} round={details.data} mood={mood} setMood={setMood} link={link} setLink={setLink}
      text={text} setText={setText} photos={photos} setPhotos={setPhotos} error={error}
      progressInput={progressInput} busy={checkin.isPending} ready={!!ready} submit={submit} />
  );

  return (
    <Screen
      padTop={false}
      header={header}
      footer={
        <>
          {error ? (
            <Body size={14} weight="medium" color={brand.deepCoral} style={{ marginBottom: 8 }} accessibilityLiveRegion="polite">
              {error}
            </Body>
          ) : null}
          <Button title="Check in" onPress={submit} loading={checkin.isPending} disabled={!ready} />
        </>
      }>
      <Card style={styles.goal}>
        <IconTile name={leagueIconName(league.data)} size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <Heading size={18}>{goal.text}</Heading>
          {goal.parent ? (
            <Body size={13} muted>
              Part of: {goal.parent.text}
            </Body>
          ) : null}
        </View>
      </Card>

      {progressInput}
      <Heading size={20} accessibilityRole="header" style={{ marginTop: 6 }}>
        How did it go this week?
      </Heading>
      <View style={styles.moods} accessibilityRole="radiogroup">
        {moods.map((m) => {
          const on = mood === m.value;
          return (
            <Pressable
              key={m.value}
              onPress={() => setMood(m.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.mood, on && styles.moodOn]}>
              <Icon name={m.icon} size={36} />
              <Body size={14} weight="bold">
                {m.label}
              </Body>
            </Pressable>
          );
        })}
      </View>

      <Label style={{ marginTop: 6 }}>Proof (optional)</Label>
      <View style={styles.photos}>
        {photos.map((p) => (
          <Pressable
            key={p.uri}
            onPress={() => setPhotos((all) => all.filter((x) => x.uri !== p.uri))}
            accessibilityRole="button"
            accessibilityLabel="Remove photo">
            <Image source={{ uri: p.uri }} style={styles.thumb} />
            <View style={styles.remove}>
              <Icon name="close" size={14} />
            </View>
          </Pressable>
        ))}
        {photos.length < 4 ? (
          <Pressable onPress={addPhoto} accessibilityRole="button" style={styles.addPhoto}>
            <Icon name="camera" size={28} />
            <Body size={13} weight="bold">
              Add photo
            </Body>
          </Pressable>
        ) : null}
      </View>
      <TextInput
        value={link}
        onChangeText={setLink}
        placeholder="Or add a link: https://"
        placeholderTextColor="#9A93A0"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel="Or add a link"
        style={[inputStyle, !linkOk && { borderColor: brand.deepCoral }]}
      />
      {!linkOk ? (
        <Body size={13} color={brand.deepCoral}>
          Links start with https://
        </Body>
      ) : null}

      <Label style={{ marginTop: 6 }}>Reflection</Label>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        placeholder="A solid week: read on the train every morning…"
        placeholderTextColor="#9A93A0"
        accessibilityLabel="Reflection"
        style={[inputStyle, styles.textarea]}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  goal: { padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  moods: { flexDirection: 'row', gap: 8 },
  mood: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: brand.stone,
    backgroundColor: brand.white,
  },
  moodOn: { borderColor: brand.deepCoral, borderWidth: 2.5, backgroundColor: '#FFEDE4' },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 76, height: 76, borderRadius: 14 },
  remove: { position: 'absolute', top: 4, right: 4, backgroundColor: brand.white, borderRadius: 10, padding: 3 },
  addPhoto: {
    width: 76,
    height: 76,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: brand.peach,
    backgroundColor: brand.white,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  textarea: { minHeight: 110, paddingTop: 14, textAlignVertical: 'top' },
});
