import { useQueries } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { TextInput, View } from 'react-native';

import { api } from '@/api/client';
import type { LeagueDetail, Period } from '@/api/contract';
import { useCreateGoal, useLeague } from '@/api/hooks';
import { Button, inputStyle } from '@/components/ui/primitives';
import { ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Heading, Label } from '@/components/ui/Text';
import { goalPrompt, leagueGoalPeriods } from '@/lib/leagueGoalPlan';

function usePlan(league: LeagueDetail) {
  const periods = leagueGoalPeriods[league.duration];
  const queries = useQueries({ queries: periods.map(period => ({
    queryKey: ['goals', period],
    queryFn: () => api.myGoals(period),
  })) });
  const goals = queries.map(q => q.data?.goals.find(({ league: ref, goal }) => ref.id === league.id && goal.isCurrent)?.goal);
  return { periods, goals, queries };
}

export function openGoalPlan(id: string, replace = false) {
  const to = { pathname: '/new-goal' as const, params: { leagueId: id, guided: '1' } };
  if (replace) router.replace(to);
  else router.push(to);
}

export function LeagueGoalPlanButton({ league, primary }: { league: LeagueDetail; primary: boolean }) {
  const { goals, queries } = usePlan(league);
  if (queries.every(q => q.isSuccess) && goals.every(Boolean)) return null;
  return <Button title="Set up my goals" variant={primary ? 'primary' : 'secondary'} onPress={() => openGoalPlan(league.id)} />;
}

export function LeagueGoalPlan({ id }: { id: string }) {
  const league = useLeague(id);
  if (league.isPending) return <Screen><LoadingState /></Screen>;
  if (league.isError) return <Screen><ErrorState error={league.error} onRetry={league.refetch} /></Screen>;
  return <Plan league={league.data} key={id} />;
}

function Plan({ league }: { league: LeagueDetail }) {
  const { periods, goals, queries } = usePlan(league);
  const [saved, setSaved] = useState<Partial<Record<Period, { id: string; text: string }>>>({});
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState<Partial<Record<Period, string>>>({});
  const locked = useRef(false);
  const create = useCreateGoal();
  const current = periods.map((p, i) => saved[p] ?? goals[i]);
  const step = current.findIndex(goal => !goal);
  const period = periods[step];
  const parent = current[step - 1];
  const leagueTarget = step === 0 && league.mode === 'theme' ? league.sharedGoal : undefined;
  const text = drafts[period] ?? leagueTarget ?? '';
  const exit = () => router.replace(`/league/${league.id}`);
  const failed = queries.find(q => q.isError);
  const header = <ScreenHeader title="Set up my goals" subtitle={league.name} />;
  if (failed) return <Screen header={header}><ErrorState error={failed.error!} onRetry={failed.refetch} /></Screen>;
  if (queries.some(q => q.isPending)) return <Screen header={header}><LoadingState /></Screen>;
  if (step === -1) return <Screen header={header}><Heading>Your goals are ready</Heading>{current.map((goal, i) => <View key={periods[i]}><Label>{periods[i]}</Label><Body>{goal!.text}</Body></View>)}<Button title="Go to league" onPress={exit} /></Screen>;

  async function save() {
    if (locked.current || !text.trim()) return;
    locked.current = true;
    setError('');
    try {
      const goal = await create.mutateAsync({ period, text: text.trim(), leagueId: league.id, parentId: parent?.id, private: false });
      setSaved(prev => ({ ...prev, [period]: goal }));
      setDrafts(prev => ({ ...prev, [period]: '' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your goal.');
    } finally {
      locked.current = false;
    }
  }
  return <Screen header={header}>
    <Label>Step {step + 1} of {periods.length} · {period} goal</Label>
    <Heading>{goalPrompt[period]}</Heading>
    {parent && <Body>Part of: {parent.text}</Body>}
    {leagueTarget && <><Body>League target: {leagueTarget}</Body><Body muted>Use the league target or edit it for your own goal.</Body></>}
    <TextInput accessibilityLabel={`Your ${period} goal`} style={inputStyle} value={text} onChangeText={value => setDrafts(prev => ({ ...prev, [period]: value }))} multiline />
    {error ? <Body accessibilityLiveRegion="polite">{error}</Body> : null}
    <Button title="Save and continue" disabled={!text.trim() || create.isPending} loading={create.isPending} onPress={save} />
    <Button title="Skip for now" variant="secondary" disabled={create.isPending} onPress={exit} />
  </Screen>;
}
