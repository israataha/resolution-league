import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSession } from '@/api/session-context';
import { USE_IN_APP_MOCK } from '@/api/transport';
import { BrandMark } from '@/components/BrandMark';
import { SPLASH_BACKGROUND } from '@/components/splash/SplashAnimation';
import { Button, inputStyle } from '@/components/ui/primitives';
import { Body, Heading } from '@/components/ui/Text';
import { GET_ATMOSPHERE_ACCOUNT_URL } from '@/constants/links';
import { brand } from '@/theme/brand';

export default function SignInScreen() {
  const { signIn } = useSession();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [askHandle, setAskHandle] = useState(false);
  const [handle, setHandle] = useState(USE_IN_APP_MOCK ? 'you.bsky.social' : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!handle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(handle);
      router.replace((next as never) ?? '/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.page}>
      <SvgXml xml={SPLASH_BACKGROUND} width={width} height={height} preserveAspectRatio="xMidYMax slice" style={StyleSheet.absoluteFill} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.content, { paddingTop: insets.top + height * 0.1, paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.hero}>
          <BrandMark size={150} />
          <Heading size={48} style={styles.title}>
            Resolution{'\n'}League
          </Heading>
          <Body size={17} weight="medium" style={styles.center}>
            Set goals with friends.{'\n'}Check in every week. Vote for the best.
          </Body>
        </View>

        <View style={styles.actions}>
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
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: brand.cream },
  content: { flex: 1, paddingHorizontal: 24, justifyContent: 'space-between' },
  hero: { alignItems: 'center', gap: 12 },
  title: { textAlign: 'center', lineHeight: 50 },
  center: { textAlign: 'center' },
  actions: { gap: 10, backgroundColor: 'rgba(255,249,243,0.92)', borderRadius: 24, padding: 16 },
});
