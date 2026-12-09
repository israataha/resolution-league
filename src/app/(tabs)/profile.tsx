import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useSession } from '@/auth/session';
import { brand, fonts } from '@/theme/brand';

export default function ProfileScreen() {
  const { actor, signOut } = useSession();
  return (
    <View style={styles.page}>
      <Text style={styles.name}>{actor?.displayName ?? actor?.handle}</Text>
      <Text style={styles.handle}>
        @{actor?.handle}
        {actor?.pronouns ? ` · ${actor.pronouns}` : ''}
      </Text>
      {actor?.description ? <Text style={styles.bio}>{actor.description}</Text> : null}
      <Text style={styles.did} selectable>
        {actor?.did}
      </Text>
      <Pressable onPress={signOut} accessibilityRole="button" style={styles.button}>
        <Text style={styles.buttonText}>Sign out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: brand.cream, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 6 },
  name: { fontFamily: fonts.heading, fontSize: 28, color: brand.ink },
  handle: { fontFamily: fonts.bodyMedium, fontSize: 16, color: brand.ink },
  bio: { fontFamily: fonts.body, fontSize: 15, color: brand.ink, textAlign: 'center', marginTop: 8, maxWidth: 320 },
  did: { fontFamily: fonts.body, fontSize: 12, color: brand.ink, opacity: 0.55 },
  button: { marginTop: 24, borderRadius: 12, borderWidth: 1, borderColor: brand.deepCoral, paddingVertical: 12, paddingHorizontal: 28 },
  buttonText: { fontFamily: fonts.bodyBold, fontSize: 15, color: brand.deepCoral },
});
