import { BrandMark } from '@/components/BrandMark';
import { GET_ATMOSPHERE_ACCOUNT_URL } from '@/constants/links';

type Props = {
  handle: string;
  onHandle: (handle: string) => void;
  busy: boolean;
  error: string | null;
  submit: () => Promise<void>;
};

export function WebSignIn({ handle, onHandle, busy, error, submit }: Props) {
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
      </form>
    </main>
  );
}
