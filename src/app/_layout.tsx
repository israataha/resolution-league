import { DMSans_400Regular, DMSans_500Medium, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import { Fraunces_700Bold } from '@expo-google-fonts/fraunces';
import { useFonts } from 'expo-font';
import { DefaultTheme, router, Stack, ThemeProvider, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { SessionProvider, useSession } from '@/auth/session';
import { SplashAnimation } from '@/components/splash/SplashAnimation';
import { brand } from '@/theme/brand';

export { ErrorBoundary } from 'expo-router';

SplashScreen.preventAutoHideAsync();

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: brand.cream, card: brand.cream, text: brand.ink, primary: brand.deepCoral, border: brand.stone },
};

/** Routes that work signed out. Invite previews are public: the link may be the first thing someone opens. */
const PUBLIC_ROUTES = new Set(['sign-in', 'invite', 'auth']);

const screenOptions = { headerShown: false, contentStyle: { backgroundColor: brand.cream } };
const modal = { presentation: 'modal' } as const;

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ Fraunces_700Bold, DMSans_400Regular, DMSans_500Medium, DMSans_700Bold });

  useEffect(() => {
    if (fontError) throw fontError;
  }, [fontError]);

  if (!fontsLoaded) return null;

  return (
    <SessionProvider>
      <ThemeProvider value={theme}>
        <StatusBar style="dark" />
        <RootNavigator />
      </ThemeProvider>
    </SessionProvider>
  );
}

function RootNavigator() {
  const { actor, isLoading } = useSession();
  const [splashDone, setSplashDone] = useState(false);
  useAuthRedirect(isLoading ? undefined : !!actor);

  // Keep the native splash up until fonts are loaded and the saved sign-in has been checked,
  // then swap it for the animated one.
  useEffect(() => {
    if (!isLoading) SplashScreen.hideAsync();
  }, [isLoading]);

  if (isLoading) return null;

  return (
    <View style={styles.root}>
      <Stack screenOptions={screenOptions}>
        <Stack.Screen name="league/[id]/round/[n]/check-in" options={modal} />
        <Stack.Screen name="new-goal" options={modal} />
      </Stack>
      {!splashDone ? (
        <View style={StyleSheet.absoluteFill}>
          <SplashAnimation onDone={() => setSplashDone(true)} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Signed out: anything but a public route goes to sign-in (which sends you on after sign-in).
 * Stack.Protected throws "Maximum update depth exceeded" on sign-out with this expo-router
 * version, so this is done by hand.
 */
function useAuthRedirect(signedIn: boolean | undefined) {
  const segments = useSegments();
  const first = segments[0] as string | undefined;
  useEffect(() => {
    if (signedIn === undefined) return;
    const isPublic = !!first && PUBLIC_ROUTES.has(first);
    if (!signedIn && !isPublic) router.replace('/sign-in');
  }, [signedIn, first]);
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: brand.cream } });
