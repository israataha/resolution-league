import { ScheduleSelect } from '@/components/leagues/ScheduleSelect';
import { DeadlineControl } from '@/components/leagues/DeadlineControl';
import { leagueDeadlines, type WeeklyDeadline } from '@/lib/leagueDeadlines';
import { defaultLeagueTarget, validLeagueTarget } from '@/lib/leagueTarget';
import { openGoalPlan } from '@/components/LeagueGoalPlan';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, Platform, Pressable, Share, StyleSheet, TextInput, View } from 'react-native';
import { roundCountFor } from '../../api/src/rounds/schedule';
import { ApiRequestError } from '@/api/client';
import type { CreateLeagueResponse, Duration, LeagueMode, Visibility } from '@/api/contract';
import { useCreateLeague, usePublicGroup, useThemes } from '@/api/hooks';
import { useSession } from '@/auth/session';
import { BrandMark } from '@/components/BrandMark';
import { Icon, type IconName } from '@/components/icons/Icon';
import { formatStartDay, nextMonday, StartDate } from '@/components/leagues/StartDate';
import { Avatar } from '@/components/ui/Avatar';
import { IconTile, iconForCategory } from '@/components/ui/LeagueIcon';
import { Button, Card, IconButton, inputStyle, multilineInputStyle, Segmented } from '@/components/ui/primitives';
import { ErrorState, LoadingState, Screen } from '@/components/ui/Screen';
import { Body, Heading, Label } from '@/components/ui/Text';
import { brand } from '@/theme/brand';

const lengths = [
  { value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }, { value: 'annual', label: 'Year' },
] as const;
const icons: IconName[] = ['reading', 'sprout', 'calendar', 'running', 'goals-active'];
const titles = ['Start a league', 'League details', 'Review'];

function Choice({ title, detail, active, icon, onPress }: {
  title: string; detail: string; active: boolean; icon?: IconName; onPress: () => void;
}) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={title} accessibilityState={{ checked: active }}
    onPress={onPress} style={[styles.choice, active && styles.active]}>
    {icon ? <IconTile name={icon} size={42} /> : <View style={[styles.radio, active && { borderColor: brand.deepCoral }]}>
      {active && <View style={styles.dot} />}
    </View>}
    <Body weight="bold">{title}</Body><Body size={13}>{detail}</Body>
  </Pressable>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <View style={{ gap: 6 }}><Body size={14} weight="bold">{label}</Body>{children}</View>;
}

export default function StartLeague() {
  const { actor } = useSession();
  const params = useLocalSearchParams<{ groupDid?: string }>();
  const groupDid = typeof params.groupDid === 'string' ? params.groupDid : '';
  const group = usePublicGroup(groupDid);
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<LeagueMode>('theme');
  const themes = useThemes(mode === 'theme');
  const [themeId, setThemeId] = useState('');
  const theme = themes.data?.find(t => t.id === themeId) ?? themes.data?.[0];
  const [name, setName] = useState<string | undefined>();
  const [icon, setIcon] = useState<IconName | undefined>();
  const [duration, setDuration] = useState<Duration>('quarter');
  const [targetDrafts, setTargetDrafts] = useState<Record<string, string>>({});
  const targetKey = `${theme?.id}/${duration}`;
  const target = targetDrafts[targetKey] ?? (theme ? defaultLeagueTarget(theme, duration) : '');
  const targetValid = mode === 'ownGoals' || validLeagueTarget(target);
  const [start, setStart] = useState(nextMonday);
  const [checkinChoice, setCheckinChoice] = useState<WeeklyDeadline>();
  const [votingChoice, setVotingChoice] = useState<WeeklyDeadline>();
  const checkin = useMemo(() => checkinChoice ?? { weekday: (start.getDay() + 6) % 7, time: '21:00' }, [checkinChoice, start]);
  const voting = useMemo(() => votingChoice ?? { weekday: (start.getDay() + 2) % 7, time: '21:00' }, [votingChoice, start]);
  const [deviceZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [timeZone, setTimeZone] = useState(deviceZone);
  const [timeZones] = useState(() => [...new Set([deviceZone, 'UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [
    'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'Europe/London', 'Europe/Paris',
    'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney',
  ])])]);
  const deadlines = useMemo(() => leagueDeadlines(start, duration, checkin, voting, timeZone), [start, duration, checkin, voting, timeZone]);
  const first = deadlines.schedules?.[0];
  const formatDeadline = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short', timeZone, hour12: true });
  const [visibility, setVisibility] = useState<Visibility>('inviteOnly');
  const [created, setCreated] = useState<CreateLeagueResponse>();
  const [feedback, setFeedback] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const pending = useRef(false);
  const create = useCreateLeague();
  const title = (name ?? (mode === 'theme' && theme ? theme.name + ' League' : '')).trim();
  const suggestedIcon = mode === 'theme' && theme ? iconForCategory(theme.category) : 'goals-active';
  const chosenIcon = icon ?? suggestedIcon;
  const selectedVisibility = groupDid ? 'open' : visibility;
  const nextAllowed = step === 0 ? mode === 'ownGoals' || !!theme : !!title && targetValid && !!deadlines.schedules;
  const goHome = () => router.replace('/');
  function back() {
    if (pending.current) return;
    setFeedback('');
    if (step > 0) setStep(step - 1);
    else if (router.canGoBack()) router.back();
    else goHome();
  }
  async function submit() {
    if (pending.current || created || uncertain || (groupDid && !group.data) || !title || !deadlines.schedules || !targetValid || (mode === 'theme' && !theme)) return;
    pending.current = true;
    setFeedback('');
    try {
      const result = await create.mutateAsync({ name: title, description: '', icon: chosenIcon, duration,
        startsAt: deadlines.startsAt, ...(groupDid && { groupDid }), roundSchedules: deadlines.schedules, mode, ...(mode === 'theme' && theme ? { themeId: theme.id, sharedGoal: target.trim() } : {}), visibility: selectedVisibility });
      setCreated(result);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status >= 400 && error.status < 500) {
        setFeedback(error.body.message);
        pending.current = false;
      } else {
        setUncertain(true);
        setFeedback('We couldn’t confirm creation. Check My leagues before starting another league.');
      }
    }
  }
  async function copy() {
    if (!created) return;
    try {
      const copied = await Clipboard.setStringAsync(created.inviteUrl);
      setFeedback(copied ? 'Invite link copied.' : 'Select the invite link above and copy it.');
    } catch { setFeedback('Select the invite link above and copy it.'); }
  }
  async function share() {
    if (!created) return;
    try {
      if (Platform.OS === 'web' && !navigator.share) return await copy();
      if (Platform.OS === 'web') await navigator.share({ title, text: `Join ${title}`, url: created.inviteUrl });
      else await Share.share({ message: `Join ${title}: ${created.inviteUrl}` });
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) setFeedback('Sharing was unavailable. You can copy the link instead.');
    }
  }
  const next = () => { setFeedback(''); setStep(step + 1); };
  const complete = !!created;
  const footer = <View style={styles.frame}>
    {complete ? <><Button title="Set up my goals" onPress={() => openGoalPlan(created.id, true)} /><Button title="Go to league" variant="secondary" onPress={() => router.replace(`/league/${created.id}`)} /></> :
      uncertain ? <Button title="Go to My leagues" onPress={goHome} /> :
      <Button title={step === 2 ? 'Create league' : 'Next'} disabled={!nextAllowed || create.isPending} loading={create.isPending} onPress={step === 2 ? submit : next} />}
  </View>;
  if (groupDid && !group.data) {
    return <Screen>{group.isError ? <ErrorState error={group.error} onRetry={group.refetch} /> : <LoadingState />}</Screen>;
  }
  return <Screen footer={footer}>
    <View style={[styles.frame, styles.scrollContent]}>
      {created ? <>
        <View style={{ alignSelf: 'flex-end' }}><IconButton icon="close" label="Close" onPress={goHome} /></View>
        <View style={styles.hero}><BrandMark size={128} /><Heading size={32} style={styles.center}>Your league is ready!</Heading>
          <Body style={styles.center}>{title} starts {formatStartDay(start)}. Invite a few friends to get going.</Body></View>
        <Card style={styles.card}><Label>Invite link</Label><View style={styles.link}>
          <Body selectable style={{ flex: 1 }} size={14} weight="medium">{created.inviteUrl}</Body>
          <IconButton icon="link" label="Copy invite link" onPress={copy} /></View>
          <Button title="Share invite" onPress={share} /></Card>
        <Card style={styles.member}>{actor && <Avatar actor={actor} size={34} />}<Body weight="bold">1 member so far: you</Body></Card>
      </> : <>
        <View style={styles.header}><IconButton icon="back" label="Back" onPress={back} /><Heading size={26} accessibilityRole="header">{titles[step]}</Heading></View>
        <View style={{ gap: 6 }}><Label>Step {step + 1} of 3</Label><View style={styles.row}>{titles.map((s, i) =>
          <View key={s} style={[styles.bar, i <= step && { backgroundColor: brand.coral }]} />)}</View></View>
        {step === 0 && <>
          <Image source={require('../../assets/illustrations/cheering-friends.png')} resizeMode="contain" style={styles.art} />
          <Heading size={21}>How will your league work?</Heading>
          <View style={styles.row}>
            <Choice title="Same goal" detail="Pick a theme. Everyone works toward one goal." active={mode === 'theme'} onPress={() => setMode('theme')} />
            <Choice title="Own goals" detail="Everyone sets a goal of their own." active={mode === 'ownGoals'} onPress={() => setMode('ownGoals')} />
          </View>
          {mode === 'theme' && <><Heading size={21}>Choose a theme</Heading>
            {themes.isPending ? <LoadingState /> : themes.isError ? <ErrorState error={themes.error} onRetry={themes.refetch} /> :
              !themes.data.length ? <Body>No themes are available. Choose Own goals to continue.</Body> :
              <View style={styles.grid}>{themes.data.map(t =>
                <Choice key={t.id} title={t.name} detail={defaultLeagueTarget(t, duration)} active={theme?.id === t.id} icon={iconForCategory(t.category)} onPress={() => setThemeId(t.id)} />)}</View>}</>}
        </>}
        {step === 1 && <>
          <Field label="Name"><TextInput accessibilityLabel="League name" value={name ?? title} onChangeText={setName} placeholder="League name" maxLength={80} style={inputStyle} /></Field>
          <Field label="Icon"><View style={styles.row}>{Array.from(new Set([...icons, suggestedIcon])).map(i =>
            <Pressable key={i} accessibilityRole="radio" accessibilityLabel={`Use ${i} icon`} accessibilityState={{ checked: i === chosenIcon }}
              onPress={() => setIcon(i)} style={[styles.icon, i === chosenIcon && styles.active]}><IconTile name={i} size={42} /></Pressable>)}</View></Field>
          <Field label="How long?"><Segmented label="League length" options={[...lengths]} value={duration} onChange={setDuration} /><Body size={13} muted>{roundCountFor[duration]} weekly rounds</Body></Field>
          {mode === 'theme' && <Field label="League target"><TextInput accessibilityLabel="League target" value={target} onChangeText={value => setTargetDrafts(prev => ({ ...prev, [targetKey]: value }))} style={multilineInputStyle} multiline />
            {!targetValid && <Body size={13}>Enter a target of up to 300 characters.</Body>}</Field>}
          <Field label="Starts"><StartDate value={start} onChange={setStart} /></Field>
          <Field label="Time zone">
            <ScheduleSelect label="Time zone" value={timeZone} options={timeZones} onChange={setTimeZone} searchable />
            <Body size={13} muted>Start date and weekly deadlines use this time zone.</Body>
          </Field>
          <DeadlineControl label="Check-ins due" value={checkin} onChange={setCheckinChoice} />
          <DeadlineControl label="Votes due" value={voting} onChange={setVotingChoice} />
          {deadlines.error && <Body accessibilityLiveRegion="polite" color={brand.deepCoral}>{deadlines.error}</Body>}
          {groupDid ? (
            <Field label="Group">
              <Body>{group.data?.group.displayName || group.data?.group.handle}</Body>
              <Body muted size={13}>Anyone can find and join this league.</Body>
            </Field>
          ) : <Field label="Who can join?"><View style={styles.row}>
            <Choice title="Invite only" detail="People with your link" active={selectedVisibility === 'inviteOnly'} onPress={() => setVisibility('inviteOnly')} />
            <Choice title="Open" detail="Anyone can find and join it" active={selectedVisibility === 'open'} onPress={() => setVisibility('open')} />
          </View></Field>}
        </>}
        {step === 2 && <>
          <Card style={styles.card}><View style={styles.member}><IconTile name={chosenIcon} size={54} /><View style={{ flex: 1 }}><Heading>{title}</Heading><Body size={13} muted>You&apos;re the admin</Body></View></View>
            {[
              ...(group.data ? [['Group', group.data.group.displayName || group.data.group.handle]] : []),
              ['Goal', mode === 'theme' ? target.trim() : 'Each member sets their own'],
              ['Type', mode === 'theme' ? `Same goal · ${theme?.name} theme` : 'Own goals'],
              ['Length', `${lengths.find(l => l.value === duration)?.label} · ${roundCountFor[duration]} weekly rounds`],
              ['Starts', formatStartDay(start)],
              ['Time zone', timeZone],
              ['First check-in due', first && formatDeadline(first.checkinDueAt)],
              ['First votes due', first && formatDeadline(first.votingClosesAt)],
              ['Who can join', selectedVisibility === 'open' ? 'Open' : 'Invite only'],
            ].map(([k,v]) => <View key={k} style={styles.summary}><Body muted size={14}>{k}</Body><Body size={14} weight="bold" style={styles.value}>{v}</Body></View>)}
          </Card>
          <View style={styles.hint}><Icon name="crown" size={32} /><Body style={{ flex: 1 }}>As admin, you&apos;ll hand out awards when the league ends.</Body></View>
        </>}
      </>}
      {feedback ? <Body accessibilityLiveRegion="polite" color={created ? brand.ink : brand.deepCoral}>{feedback}</Body> : null}
    </View>
  </Screen>;
}
const styles = StyleSheet.create({
  scrollContent: { paddingBottom: 12 },
  frame: { alignSelf: 'center', width: '100%', maxWidth: 660, gap: 14 },
  header: { flexDirection: 'row', gap: 10, alignItems: 'center' }, row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  bar: { flex: 1, height: 5, borderRadius: 4, backgroundColor: brand.stone },
  art: { width: 195, height: 102, alignSelf: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, choice: { flexGrow: 1, flexBasis: '46%', padding: 14, gap: 5, backgroundColor: brand.white, borderColor: brand.stone, borderWidth: 1.5, borderRadius: 16 },
  active: { borderColor: brand.deepCoral, backgroundColor: '#FFF1E8' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: '#B7A99B', alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: brand.deepCoral }, icon: { borderRadius: 14, borderWidth: 2, borderColor: 'transparent', padding: 2 },
  card: { padding: 18, gap: 12 }, member: { padding: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }, summary: { flexDirection: 'row', gap: 12, justifyContent: 'space-between', borderBottomWidth: 1, borderColor: brand.stone, paddingVertical: 10 },
  value: { flex: 1, textAlign: 'right' }, hint: { borderRadius: 16, padding: 14, alignItems: 'center', flexDirection: 'row', gap: 10, backgroundColor: '#FFF1E8' },
  hero: { alignItems: 'center', gap: 10, paddingVertical: 12 }, center: { textAlign: 'center' }, link: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: brand.cream, padding: 8, borderRadius: 12 },
});
