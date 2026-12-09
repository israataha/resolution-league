import { useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Icon } from '@/components/icons/Icon';
import { useSession } from '@/auth/session';
import { DEMO_ACCOUNTS, type DemoAccount } from '@/constants/demoAccounts';
import { GET_ATMOSPHERE_ACCOUNT_URL } from '@/constants/links';
import { brand, fonts } from '@/theme/brand';

export default function SignInScreen() {
  const { signIn } = useSession();
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function submit() {
    if (!handle.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(handle);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function pickDemo(account: DemoAccount) {
    setHandle(account.handle);
    setError(null);
    if (account.password) {
      await Clipboard.setStringAsync(account.password, { android: { isSensitive: true } });
      setCopied(account.handle);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.hero}>
        <Icon name="mountain-flag" size={120} />
        <Text style={styles.title}>Resolution League</Text>
        <Text style={styles.subtitle}>Set goals, check in with friends, and climb the leaderboard.</Text>
      </View>

      <View style={styles.form}>
        <Text style={styles.label}>Your Atmosphere handle</Text>
        <TextInput
          value={handle}
          onChangeText={setHandle}
          placeholder="alice.bsky.social"
          placeholderTextColor={brand.ink + '80'}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          returnKeyType="go"
          onSubmitEditing={submit}
          editable={!busy}
          style={styles.input}
        />
        {error && <Text style={styles.error}>{error}</Text>}
        <Pressable
          onPress={submit}
          disabled={busy || !handle.trim()}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, (busy || !handle.trim()) && styles.disabled, pressed && { opacity: 0.85 }]}>
          {busy ? <ActivityIndicator color={brand.white} /> : <Text style={styles.buttonText}>Sign in</Text>}
        </Pressable>
        <Pressable onPress={() => Linking.openURL(GET_ATMOSPHERE_ACCOUNT_URL)} accessibilityRole="link">
          <Text style={styles.link}>Get an Atmosphere account</Text>
        </Pressable>

        {/* Demo accounts: remove before launch (see src/constants/demoAccounts.ts). */}
        <Text style={styles.label}>Demo accounts</Text>
        <View style={styles.chips}>
          {DEMO_ACCOUNTS.map((a) => (
            <Pressable
              key={a.handle}
              onPress={() => pickDemo(a)}
              accessibilityRole="button"
              accessibilityLabel={`Use demo account ${a.name}`}
              style={[styles.chip, handle === a.handle && styles.chipActive]}>
              <Text style={[styles.chipText, handle === a.handle && { color: brand.white }]}>{a.name}</Text>
            </Pressable>
          ))}
        </View>
        {copied === handle && <Text style={styles.hint}>Password copied. Paste it on the sign-in page.</Text>}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: brand.cream, padding: 24, justifyContent: 'center', gap: 32 },
  hero: { alignItems: 'center', gap: 8 },
  title: { fontFamily: fonts.heading, fontSize: 32, color: brand.ink, textAlign: 'center' },
  subtitle: { fontFamily: fonts.body, fontSize: 16, color: brand.ink, opacity: 0.75, textAlign: 'center' },
  form: { gap: 12 },
  label: { fontFamily: fonts.bodyMedium, fontSize: 14, color: brand.ink },
  input: {
    fontFamily: fonts.body,
    fontSize: 16,
    color: brand.ink,
    backgroundColor: brand.white,
    borderWidth: 1,
    borderColor: brand.stone,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: brand.stone, backgroundColor: brand.white, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  chipActive: { backgroundColor: brand.deepCoral, borderColor: brand.deepCoral },
  chipText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: brand.ink },
  hint: { fontFamily: fonts.body, fontSize: 13, color: brand.ink, opacity: 0.75 },
  error: { fontFamily: fonts.body, fontSize: 14, color: brand.deepCoral },
  button: { backgroundColor: brand.deepCoral, borderRadius: 12, paddingVertical: 15, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  buttonText: { fontFamily: fonts.bodyBold, fontSize: 16, color: brand.white },
  link: { fontFamily: fonts.bodyMedium, fontSize: 14, color: brand.deepCoral, textAlign: 'center', paddingVertical: 8 },
});
