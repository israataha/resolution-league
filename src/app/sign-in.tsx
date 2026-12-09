import { WebSignIn } from '@/components/web/WebSignIn';
import * as Clipboard from 'expo-clipboard';
import { Redirect, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { destination } from '@/auth/login-return';
import { useSession } from '@/auth/session';
import { USE_IN_APP_MOCK } from '@/api/transport';
import { BrandMark } from '@/components/BrandMark';
import { MountainBackground } from '@/components/splash/MountainBackground';
import { Button, inputStyle } from '@/components/ui/primitives';
import { Body, Heading } from '@/components/ui/Text';
import { DEMO_ACCOUNTS, type DemoAccount } from '@/constants/demoAccounts';
import { GET_ATMOSPHERE_ACCOUNT_URL } from '@/constants/links';
import { brand } from '@/theme/brand';

export default function SignInScreen() {
  const { actor, signIn } = useSession();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Short screens (an open iPhone Duo, landscape, the keyboard up) get a smaller logo and title.
  // Wide ones put the logo beside the form.
  const wide = width >= 700 && width > height;
  const compact = height < 760;
  const [askHandle, setAskHandle] = useState(false);
  const [handle, setHandle] = useState(USE_IN_APP_MOCK ? 'you.bsky.social' : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function pickDemo(account: DemoAccount) {
    setHandle(account.handle);
    setError(null);
    if (account.password) {
      await Clipboard.setStringAsync(account.password, { android: { isSensitive: true } });
      setCopied(account.handle);
    }
  }

  async function submit() {
    if (!handle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(handle, next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  // An invite opened from sign-in can leave the original screen in the back stack.
  if (actor && !busy) return <Redirect href={destination(next)} />;

  if (Platform.OS === 'web') {
    return <WebSignIn handle={handle} onHandle={setHandle} pickDemo={USE_IN_APP_MOCK ? undefined : pickDemo} copied={copied} busy={busy} error={error} submit={submit} />;
  }

  return (
    <View style={styles.page}>
      <MountainBackground />
      {/* A ScrollView that iOS insets for the keyboard, rather than KeyboardAvoidingView: it keeps working
          when the app runs in a window smaller than the screen (iPad, an open iPhone Duo), where the
          keyboard's screen frame doesn't line up with the app's. */}
      <ScrollView
        style={StyleSheet.absoluteFill}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={[
          styles.content,
          wide && styles.contentWide,
          {
            paddingTop: insets.top + (compact ? 16 : height * 0.08),
            paddingBottom: insets.bottom + 24,
            paddingLeft: insets.left + 24,
            paddingRight: insets.right + 24,
          },
        ]}>
        <View style={[styles.hero, wide && styles.heroWide]}>
          <BrandMark size={compact ? 88 : 150} />
          <Heading size={compact ? 36 : 48} style={[styles.title, compact && { lineHeight: 38 }]}>
            Resolution{'\n'}League
          </Heading>
          <Body size={compact ? 15 : 17} weight="medium" style={styles.center}>
            Set goals with friends.{'\n'}Check in every week. Vote for the best.
          </Body>
        </View>

        <View style={[styles.actions, wide && styles.actionsWide]}>
          {askHandle ? (
            <>
              <Body weight="bold" size={14}>
                Your Atmosphere handle
              </Body>
              <TextInput
                value={handle}
                onChangeText={setHandle}
                placeholder="alice.bsky.social"
                placeholderTextColor="#9A93A0"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                keyboardType="email-address"
                returnKeyType="go"
                onSubmitEditing={submit}
                autoFocus
                accessibilityLabel="Your Atmosphere handle"
                style={inputStyle}
              />
              <Body size={13} muted>
                The handle you use on Bluesky or any other Atmosphere app.
              </Body>
              {error ? (
                <Body size={14} weight="medium" color={brand.deepCoral} accessibilityLiveRegion="polite">
                  {error}
                </Body>
              ) : null}
              <Button title="Continue" onPress={submit} loading={busy} disabled={!handle.trim()} />
              {/* Demo accounts: remove before launch (see src/constants/demoAccounts.ts). The in-app mock takes any handle. */}
              {USE_IN_APP_MOCK ? null : (
                <>
                  <Body size={13} weight="bold" muted style={{ marginTop: 4 }}>
                    Demo accounts
                  </Body>
                  <View style={styles.chips}>
                    {DEMO_ACCOUNTS.map((a) => {
                      const active = handle === a.handle;
                      return (
                        <Pressable
                          key={a.handle}
                          onPress={() => pickDemo(a)}
                          accessibilityRole="button"
                          accessibilityLabel={`Use demo account ${a.name}`}
                          accessibilityState={{ selected: active }}
                          style={[styles.chip, active && styles.chipActive]}>
                          <Body size={13} weight="medium" color={active ? brand.white : undefined}>
                            {a.name}
                          </Body>
                        </Pressable>
                      );
                    })}
                  </View>
                  {copied === handle ? (
                    <Body size={13} muted>
                      Password copied. Paste it on the sign-in page.
                    </Body>
                  ) : null}
                </>
              )}
            </>
          ) : (
            <Button title="Sign in with your Atmosphere account" onPress={() => setAskHandle(true)} />
          )}
          <Button
            title="Get an Atmosphere account"
            variant="secondary"
            onPress={() => WebBrowser.openBrowserAsync(GET_ATMOSPHERE_ACCOUNT_URL)}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: brand.cream },
  content: { flexGrow: 1, justifyContent: 'space-between', gap: 24, width: '100%', maxWidth: 480, alignSelf: 'center' },
  contentWide: { maxWidth: 960, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 48 },
  heroWide: { flex: 1 },
  actionsWide: { flex: 1, maxWidth: 420 },
  hero: { alignItems: 'center', gap: 12 },
  title: { textAlign: 'center', lineHeight: 50 },
  center: { textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderColor: brand.stone, backgroundColor: brand.white, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipActive: { backgroundColor: brand.deepCoral, borderColor: brand.deepCoral },
  actions: { gap: 10, backgroundColor: 'rgba(255,249,243,0.92)', borderRadius: 24, padding: 16 },
});
