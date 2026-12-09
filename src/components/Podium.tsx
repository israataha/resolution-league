import { StyleSheet, View } from 'react-native';

import type { Actor } from '@/api/contract';
import { Icon } from '@/components/icons/Icon';
import { Avatar } from '@/components/ui/Avatar';
import { Body, Heading } from '@/components/ui/Text';
import { ordinal } from '@/lib/format';
import { brand } from '@/theme/brand';

export type PodiumEntry = { actor: Actor; name: string; points: number; place: number };

const heights = { 1: 120, 2: 92, 3: 72 } as const;
const fills = { 1: brand.coral, 2: '#FFF1E2', 3: brand.teamBlue } as const;

/** Top three on the brand podiums: 2nd, 1st, 3rd from left to right. */
export function Podium({ entries }: { entries: PodiumEntry[] }) {
  const top = entries.filter((e) => e.place <= 3).slice(0, 3);
  const order = [2, 1, 3].map((p) => top.find((e) => e.place === p)).filter(Boolean) as PodiumEntry[];
  return (
    <View style={styles.row} accessibilityRole="summary">
      {order.map((e) => {
        const place = e.place as 1 | 2 | 3;
        return (
          <View key={e.actor.did} style={styles.col} accessible accessibilityLabel={`${ordinal(place)}: ${e.name}, ${e.points} points`}>
            {place === 1 ? <Icon name="crown" size={30} /> : null}
            <Avatar actor={e.actor} size={place === 1 ? 52 : 44} />
            <Body weight="bold" size={14} numberOfLines={1}>
              {e.name}
            </Body>
            <View style={[styles.block, { height: heights[place], backgroundColor: fills[place] }]}>
              <Heading size={22}>{ordinal(place)}</Heading>
              <Body size={13} weight="bold">
                {e.points} pts
              </Body>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 6, paddingTop: 8 },
  col: { flex: 1, alignItems: 'center', gap: 4, maxWidth: 120 },
  block: {
    alignSelf: 'stretch',
    borderWidth: 3,
    borderColor: brand.ink,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderBottomWidth: 0,
    alignItems: 'center',
    paddingTop: 10,
    gap: 2,
  },
});
