import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import type { Actor } from '@/api/contract';
import { avatarColors, brand, fonts } from '@/theme/brand';
import { Body } from './Text';

/** Name to show for an atproto account: display name, else @handle. */
export function displayName(actor: Actor, meDid?: string) {
  if (meDid && actor.did === meDid) return 'You';
  return actor.displayName?.trim() || `@${actor.handle}`;
}

/** Same person, same colour, on every screen: hash the DID (stable across handle changes). */
function colorFor(did: string) {
  let h = 0;
  for (let i = 0; i < did.length; i++) h = (h * 31 + did.charCodeAt(i)) | 0;
  return avatarColors[Math.abs(h) % avatarColors.length];
}

function initial(actor: Actor) {
  const source = actor.displayName?.trim() || actor.handle;
  return source.charAt(0).toUpperCase();
}

/** The person's Bluesky profile picture, or their initial on a palette colour. */
export function Avatar({ actor, size = 40, ring = brand.white }: { actor: Actor; size?: number; ring?: string }) {
  const [failed, setFailed] = useState(false);
  const frame = { width: size, height: size, borderRadius: size / 2, borderColor: ring };
  if (actor.avatar && !failed) {
    return (
      <Image
        source={{ uri: actor.avatar }}
        onError={() => setFailed(true)}
        style={[styles.base, frame]}
        accessibilityLabel={displayName(actor)}
      />
    );
  }
  return (
    <View
      style={[styles.base, frame, { backgroundColor: colorFor(actor.did) }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={displayName(actor)}>
      <Body size={Math.round(size * 0.42)} style={{ fontFamily: fonts.bodyBold }}>
        {initial(actor)}
      </Body>
    </View>
  );
}

/** Overlapping row of avatars ("A P S · 6 members"). */
export function AvatarStack({ actors, size = 26, max = 3 }: { actors: Actor[]; size?: number; max?: number }) {
  return (
    <View style={styles.stack}>
      {actors.slice(0, max).map((a, i) => (
        <View key={a.did} style={{ marginLeft: i === 0 ? 0 : -size * 0.3 }}>
          <Avatar actor={a} size={size} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  base: { borderWidth: 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  stack: { flexDirection: 'row', alignItems: 'center' },
});
