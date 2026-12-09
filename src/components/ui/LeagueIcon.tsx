import { View } from 'react-native';

import type { Theme } from '@/api/contract';
import { Icon, type IconName } from '@/components/icons/Icon';
import { svgs } from '@/components/icons/svgs.generated';
import { radius, tileColors } from '@/theme/brand';

/** Goal / theme categories from the API, mapped to the category icons we have. */
const categoryIcons: Record<string, IconName> = {
  reading: 'reading',
  writing: 'writing',
  fitness: 'running',
  running: 'running',
  wellness: 'wellness',
  habit: 'habit',
};

export function iconForCategory(category?: string): IconName {
  return (category && categoryIcons[category]) || 'habit';
}

/** Picks the icon for a league: its own icon name if we have it, else its theme's category. */
export function leagueIconName(league: { icon?: string; theme?: Theme; name?: string }): IconName {
  if (league.icon && league.icon in svgs) return league.icon as IconName;
  if (league.theme) return iconForCategory(league.theme.category);
  // Own-goal leagues have no category; guess from the name, else a general habit icon.
  const n = league.name?.toLowerCase() ?? '';
  if (/run|walk|move|fit|step/.test(n)) return 'running';
  if (/read|book/.test(n)) return 'reading';
  if (/writ|word/.test(n)) return 'writing';
  return 'habit';
}

const tints: Partial<Record<IconName, string>> = {
  reading: tileColors[0],
  running: tileColors[1],
  writing: tileColors[2],
  wellness: tileColors[3],
  habit: tileColors[4],
};

/** Category icon on a soft square tile. */
export function IconTile({ name, size = 60 }: { name: IconName; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius.tile,
        backgroundColor: tints[name] ?? tileColors[0],
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <Icon name={name} size={Math.round(size * 0.72)} />
    </View>
  );
}
