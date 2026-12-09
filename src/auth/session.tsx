import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, ApiRequestError } from '@/api/client';
import type { Actor } from '@/api/contract';
import { getToken, setToken } from '@/api/session';

type Session = {
  /** True until the saved token has been checked on launch. */
  isLoading: boolean;
  /** Set when signed in. */
  actor: Actor | null;
  signIn: (handle: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession must be used inside <SessionProvider>');
  return s;
}

const MESSAGES: Record<string, string> = {
  access_denied: 'Sign-in was cancelled.',
  login_failed: 'Sign-in did not finish. Try again.',
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const [actor, setActor] = useState<Actor | null>(null);
  const [isLoading, setLoading] = useState(true);

  // Restore the saved token on launch. A rejected token (expired, revoked) signs the person out.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (await getToken()) {
          const me = await api.me();
          if (!cancelled) setActor(me);
        }
      } catch (e) {
        if (e instanceof ApiRequestError && e.status === 401) await setToken(null);
        // Any other failure (offline, API down): stay signed out for now, but keep the token for next launch.
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (handle: string) => {
    // Resolves to resolutionleague://auth in a development build or release; exp://... in Expo Go.
    const redirectUri = Linking.createURL('auth');
    const { authorizeUrl } = await api.login({ handle: handle.trim(), redirectUri });
    const result = await WebBrowser.openAuthSessionAsync(authorizeUrl, redirectUri);
    if (result.type !== 'success') throw new Error('Sign-in was cancelled.');
    const params = new URL(result.url).searchParams;
    const error = params.get('error');
    if (error) throw new Error(MESSAGES[error] ?? 'Sign-in failed.');
    const token = params.get('token');
    if (!token) throw new Error('Sign-in did not return a session.');
    await setToken(token);
    try {
      setActor(await api.me());
    } catch (e) {
      await setToken(null);
      throw e;
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Offline: the local token is removed anyway.
    }
    await setToken(null);
    setActor(null);
  }, []);

  const value = useMemo(() => ({ isLoading, actor, signIn, signOut }), [isLoading, actor, signIn, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
