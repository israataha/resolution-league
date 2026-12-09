import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { LeagueGoalPlan } from '@/components/LeagueGoalPlan';
import { ApiRequestError } from '@/api/client';
import type { Period } from '@/api/contract';
import { useCreateGoal, useMyGoals, useMyLeagues } from '@/api/hooks';
import { Icon } from '@/components/icons/Icon';
import { iconForCategory } from '@/components/ui/LeagueIcon';
import { Button, inputStyle, Segmented } from '@/components/ui/primitives';
import { Screen, ScreenHeader } from '@/components/ui/Screen';
import { Body, Label } from '@/components/ui/Text';
import { brand } from '@/theme/brand';

const periods: { value: Period; label: string }[] = [
  { value: 'weekly', label: 'Week' },
  { value: 'monthly', label: 'Month' },
  { value: 'quarterly', label: 'Quarter' },
  { value: 'annual', label: 'Year' },
];
const categories = ['reading', 'writing', 'fitness', 'wellness', 'habit'] as const;
const PRIVATE = '__private__';

export default function NewGoalScreen() {
  const params = useLocalSearchParams<{ leagueId?: string; period?: Period; guided?: string }>();
  if (params.guided === '1' && params.leagueId) return <LeagueGoalPlan id={params.leagueId} />;
  return <NewGoalForm params={params} />;
}

function NewGoalForm({ params }: { params: { leagueId?: string; period?: Period } }) {
  const [period, setPeriod] = useState<Period>(params.period ?? 'weekly');
  const [where, setWhere] = useState<string>(params.leagueId ?? PRIVATE);
  const [text, setText] = useState('');
  const [category, setCategory] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const leagues = useMyLeagues();
  const create = useCreateGoal();
  const isPrivate = where === PRIVATE;

  const monthlyGoals = useMyGoals('monthly', !isPrivate && period === 'weekly');
  const parent = !isPrivate && period === 'weekly'
    ? monthlyGoals.data?.goals.find(({ goal, league }) => league.id === where && goal.period === 'monthly' && goal.isCurrent)?.goal
    : undefined;

  function save() {
    if (!text.trim()) return;
    setError(null);
    create.mutate(
      {
        period,
        text: text.trim(),
        category,
        leagueId: isPrivate ? undefined : where,
        parentId: parent?.id,
        private: isPrivate,
      },
      {
        onSuccess: () => router.back(),
        onError: (e) => setError(e instanceof ApiRequestError ? e.body.message : e.message),
      },
    );
  }

  return (
    <Screen
      padTop={false}
      header={<ScreenHeader back="close" title="New goal" />}
      footer={
        <>
          {error ? (
            <Body size={14} weight="medium" color={brand.deepCoral} style={{ marginBottom: 8 }}>
              {error}
            </Body>
          ) : null}
          <Button title="Save goal" onPress={save} disabled={!text.trim()} loading={create.isPending} />
        </>
      }>
      <Label>For</Label>
      <Segmented label="Goal period" options={periods} value={period} onChange={setPeriod} />

      <Label style={{ marginTop: 6 }}>Goal</Label>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder={period === 'weekly' ? 'Read 100 pages' : 'Read 4 books'}
        placeholderTextColor="#9A93A0"
        accessibilityLabel="Goal"
        autoFocus
        style={inputStyle}
      />
      {parent ? (
        <Body size={13} muted>
          Part of: {parent.text}
        </Body>
      ) : null}

      <Label style={{ marginTop: 6 }}>Shared with</Label>
      <View style={styles.chips}>
        {(leagues.data ?? []).map((l) => (
          <Chip key={l.id} label={l.name} on={where === l.id} onPress={() => setWhere(l.id)} />
        ))}
        <Chip label="Only me" icon on={isPrivate} onPress={() => setWhere(PRIVATE)} />
      </View>
      <Body size={13} muted>
        {isPrivate
          ? 'Private goals are stored in your own private space. Only you can see them.'
          : 'League members can see this goal and your check-ins for it.'}
      </Body>

      <Label style={{ marginTop: 6 }}>Category</Label>
      <View style={styles.chips}>
        {categories.map((c) => (
          <Chip key={c} label={c[0].toUpperCase() + c.slice(1)} category={c} on={category === c} onPress={() => setCategory(category === c ? undefined : c)} />
        ))}
      </View>
    </Screen>
  );
}

function Chip({ label, on, onPress, icon, category }: { label: string; on: boolean; onPress: () => void; icon?: boolean; category?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      style={[styles.chip, on && styles.chipOn]}>
      {icon ? <Icon name="lock" size={16} /> : null}
      {category ? <Icon name={iconForCategory(category)} size={22} /> : null}
      <Body size={14} weight="bold">
        {label}
      </Body>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: brand.stone,
    backgroundColor: brand.white,
  },
  chipOn: { borderColor: brand.deepCoral, backgroundColor: '#FFEDE4' },
});
