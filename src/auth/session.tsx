import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, ApiRequestError } from '@/api/client';
import type { Actor } from '@/api/contract';
import { getToken, setToken, loginStorage } from '@/api/session';
import { send, USE_IN_APP_MOCK } from '@/api/transport';

import { loginReturn, type LoginDestination } from './login-return';

WebBrowser.maybeCompleteAuthSession();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // A 4xx won't fix itself on retry.
      retry: (count, err) => !(err instanceof ApiRequestError && err.status < 500) && count < 2,
    },
  },
});

type Session = {
  /** True until the saved token has been checked on launch. */
  isLoading: boolean;
  /** Set when signed in. Their DID is how screens know which rows are "you". */
  actor: Actor | null;
  finishLogin: (token: string) => Promise<LoginDestination>;
  pendingDestination: () => Promise<LoginDestination | null>;
  signIn: (handle: string, next?: unknown) => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession must be used inside <SessionProvider>');
  return s;
}

/** The signed-in person, shaped like a query so screens can read `.data`. */
export function useMe() {
  return { data: useSession().actor ?? undefined };
}

const MESSAGES: Record<string, string> = {
  access_denied: 'Sign-in was cancelled.',
  login_failed: 'Sign-in did not finish. Try again.',
};

/** Reads `token` or `error` from the URL the API redirects back to. */
function tokenFromRedirect(url: string): string {
  const { queryParams } = Linking.parse(url);
  const error = queryParams?.error;
  if (error) throw new Error(MESSAGES[String(error)] ?? 'Sign-in failed.');
  const token = queryParams?.token;
  if (typeof token !== 'string' || !token) throw new Error('Sign-in did not return a session.');
  return token;
}

/**
 * atproto sign-in: the API runs OAuth with the person's PDS (a confidential client),
 * then redirects back to us with a session token. The app never sees atproto credentials.
 */
async function authorize(handle: string): Promise<string> {
  // Resolves to resolutionleague://auth in a development build or release; exp://... in Expo Go.
  const redirectUri = Linking.createURL('auth');
  const { authorizeUrl } = await api.login({ handle, redirectUri });

  if (USE_IN_APP_MOCK) {
    // No browser needed: ask the in-app mock's callback where it would redirect.
    const url = new URL(authorizeUrl);
    const res = await send(url.pathname + url.search, { method: 'GET', redirect: 'manual' });
    const location = res.headers.get('location');
    if (!location) throw new Error('Mock sign-in did not redirect.');
    return tokenFromRedirect(location);
  }

  const result = await WebBrowser.openAuthSessionAsync(authorizeUrl, redirectUri);
  if (result.type !== 'success') throw new Error('Sign-in was cancelled.');
  return tokenFromRedirect(result.url);
}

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

  const flow = useMemo(() => loginReturn(loginStorage, async (token, account) => {
    const me = await api.me(token);
    if (!USE_IN_APP_MOCK && me.did !== account && me.handle.toLowerCase() !== account.toLowerCase()) {
      throw new Error('Sign in with the account you selected.');
    }
    await setToken(token);
    queryClient.clear();
    setActor(me);
  }), []);

  const signIn = useCallback(async (handle: string, next?: unknown) => {
    const account = handle.trim().replace(/^@/, '');
    await flow.begin(account, next);
    const token = await authorize(account);
    router.replace(await flow.finish(token));
  }, [flow]);

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Offline: the local token is removed anyway.
    }
    await flow.clear();
    await setToken(null);
    queryClient.clear();
    setActor(null);
  }, [flow]);

  const value = useMemo(() => ({ isLoading, actor, signIn, signOut, finishLogin: flow.finish, pendingDestination: flow.pending }), [isLoading, actor, signIn, signOut, flow]);
  return (
    <QueryClientProvider client={queryClient}>
      <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
    </QueryClientProvider>
  );
}
