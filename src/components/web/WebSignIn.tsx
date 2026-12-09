import { BrandMark } from '@/components/BrandMark';
import { DEMO_ACCOUNTS, type DemoAccount } from '@/constants/demoAccounts';
import { GET_ATMOSPHERE_ACCOUNT_URL } from '@/constants/links';

type Props = {
  handle: string;
  onHandle: (handle: string) => void;
  pickDemo?: (account: DemoAccount) => Promise<void>;
  copied: string | null;
  busy: boolean;
  error: string | null;
  submit: () => Promise<void>;
};

export function WebSignIn({ handle, onHandle, pickDemo, copied, busy, error, submit }: Props) {
  return (
    <main className="rl-login">
      <div className="rl-wordmark"><BrandMark /><span>Resolution<br />League</span></div>
      <form className="rl-login-card" onSubmit={event => { event.preventDefault(); if (!busy && handle.trim()) void submit(); }}>
        <BrandMark size={110} />
        <h1>Welcome to the league</h1>
        <p>Sign in with your Atmosphere account. If you use Bluesky, you already have one.</p>
        <label htmlFor="atmosphere-handle">Your handle</label>
        <input id="atmosphere-handle" name="handle" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="you.bsky.social" value={handle} onChange={event => onHandle(event.target.value)} required />
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in with your Atmosphere account'}</button>
        <a className="rl-secondary" href={GET_ATMOSPHERE_ACCOUNT_URL} target="_blank" rel="noreferrer">Get an Atmosphere account</a>
        {pickDemo && <details className="rl-demo-accounts"><summary>Demo accounts</summary>
          <div>{DEMO_ACCOUNTS.map(account => <button key={account.handle} type="button" onClick={() => void pickDemo(account)}>{account.name}</button>)}</div>
          {copied === handle && <small role="status">Password copied. Paste it on the sign-in page.</small>}
        </details>}
      </form>
    </main>
  );
}
