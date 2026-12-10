import { isValidHandle } from '@atproto/syntax';
import { client, metadata, origin } from './client';
import { nonce } from '../../src/auth/store';

const cookie = '__Host-waitlist';
const sites = [origin, 'https://resolutionleague.com', 'https://www.resolutionleague.com'];
const headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
function page(message: string, status = 200) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Early access · Resolution League</title><body style="background:#fff9f3;color:#2b2633;font:18px/1.6 system-ui;margin:10vh auto;padding:24px;max-width:38rem"><main><h1>Resolution League early access</h1><p>${message}</p><a style="color:#983b31" href="/#join">${status === 200 ? 'Back to Resolution League' : 'Return to the form and try again'}</a></main></body></html>`,
    { status, headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } });
}

export async function handle(request: Request, db: D1Database, create = client) {
  const url = new URL(request.url);
  if (url.origin !== origin) return page('Open the Resolution League homepage to sign up.', 400);
  if (url.pathname === '/waitlist/client-metadata.json' && request.method === 'GET') return Response.json(metadata);
  if (url.pathname === '/waitlist/start' && request.method === 'POST') {
    if (!sites.includes(request.headers.get('Origin') ?? '')) return page('Start sign-in from the Resolution League homepage.', 403);
    try {
      const form = await request.formData();
      const handle = String(form.get('handle') ?? '').trim().replace(/^@/, '').toLowerCase();
      if (!isValidHandle(handle)) return page('Enter your full AT Protocol handle, such as name.bsky.social.', 400);
      if (form.get('consent') !== 'join') return page('Confirm that you want to join the private early-access list.', 400);
      const browser = nonce();
      const login = await create(db, browser).authorize(handle);
      if (login.protocol !== 'https:') throw new Error('Invalid login URL');
      return new Response(null, {status: 303, headers: {...headers, location: login.href,
        'set-cookie': `${cookie}=${browser}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`}});
    } catch (e) {
      // Report categories only. Provider errors can include account identifiers and URLs.
      const reason = e instanceof Error ? e.message : '';
      const category = ['handle_resolution_failed', 'unknown_handle', 'Missing proof key'].includes(reason) ? reason
        : /D1|prepare|database/i.test(reason) ? 'storage'
        : /AbortSignal|not a function/i.test(reason) ? 'runtime'
        : e instanceof Error ? e.name : 'unknown';
      console.warn('Waitlist initiation failed', category);
      return page('Sign-in could not start. Check your handle and try again.', 400); }
  }
  if (url.pathname === '/waitlist/callback' && request.method === 'GET') {
    const browser = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-waitlist=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
    if (!browser) return page('Your sign-in session expired. Start again in the same browser.', 400);
    let response: Response;
    try {
      const did = await create(db, browser).verify(url.searchParams);
      await db.prepare('INSERT INTO waitlist(did) VALUES (?) ON CONFLICT(did) DO NOTHING').bind(did).run();
      response = page('You’re on the private early-access list. Thanks for joining!');
    } catch {
      response = page(url.searchParams.get('error') === 'access_denied' ? 'Sign-in was canceled.' : 'We could not complete this signup. Please start again.', 400);
    }
    response.headers.set('set-cookie', `${cookie}=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
    return response;
  }
  return page('Page unavailable.', 404);
}
