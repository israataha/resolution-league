export type LoginDestination = '/' | `/invite/${string}`;

export function destination(next: unknown): LoginDestination {
  const match = typeof next === 'string' && /^\/(?:invite|i)\/([A-Za-z0-9_-]{1,128})$/.exec(next);
  return match ? `/invite/${match[1]}` : '/';
}

type Storage = {
  read(): Promise<string | null>;
  write(value: string | null): Promise<void>;
};

export function loginReturn(storage: Storage, establish: (token: string, account: string) => Promise<void>) {
  let completion: { token: string; promise: Promise<LoginDestination> } | undefined;

  async function pending() {
    const raw = await storage.read();
    if (!raw) return null;
    try {
      const { next, expires, account } = JSON.parse(raw);
      return typeof expires === 'number' && expires > Date.now() && typeof account === 'string' && account ? { next: destination(next), account } : null;
    } catch { return null; }
  }

  return {
    async begin(account: string, next: unknown) {
      completion = undefined;
      await storage.write(JSON.stringify({ account, next: destination(next), expires: Date.now() + 10 * 60_000 }));
    },
    async pending() { return (await pending())?.next ?? null; },
    finish(token: string) {
      // Both the browser promise and the /auth route can receive the same callback.
      if (completion?.token === token) return completion.promise;
      if (completion) return Promise.reject(new Error('Another sign-in is finishing.'));
      const promise = (async () => {
        const attempt = await pending();
        if (!attempt) throw new Error('Sign-in expired. Please sign in again.');
        await establish(token, attempt.account);
        await storage.write(null);
        return attempt.next;
      })();
      completion = { token, promise };
      return promise;
    },
    async clear() {
      completion = undefined;
      await storage.write(null);
    },
  };
}

/** Only an Expo Go invite can override the initial Home route. */
export function launchInvite(url: string | null) {
  if (!url) return null;
  try {
    const launch = new URL(url);
    if (!['exp:', 'exps:'].includes(launch.protocol) || !launch.pathname.startsWith('/--/')) return null;
    const invite = destination(launch.pathname.slice(3));
    return invite === '/' ? null : invite;
  } catch {
    return null;
  }
}
