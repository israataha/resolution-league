// Persistent demo setup and end-to-end check against the deployed real API.
// Run from api/: API_URL=https://api.resolutionleague.com node scripts/live-api-check.mjs --confirm-demo-writes
// Uses only the public throwaway fixtures from src/constants/demoAccounts.ts. Tokens/passwords stay in memory.
// Creates a league, goals, photo check-ins, ballots and an award; intentionally leaves them for the demo.
// Does not delete anything. Every failure is reported as a fixed stage/status, never response HTML or redirects.
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

class LiveCheckError extends Error {}
const check = (condition, stage) => { if (!condition) throw new LiveCheckError(stage); };
const API = (process.env.API_URL ?? 'https://api.resolutionleague.com').replace(/\/+$/, '');
const PDS = (process.env.PDS_URL ?? 'https://pds.crate.social').replace(/\/+$/, '');
const REDIRECT = 'resolutionleague://auth';
const TIMEOUT = 30_000;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
let leagueId;

async function request(url, init = {}, stage = 'request') {
  try { return await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT) }); }
  catch { throw new LiveCheckError(`${stage}: network request failed or timed out`); }
}
async function jsonResponse(response, stage, expected = 200) {
  check(response.status === expected, `${stage}: HTTP ${response.status}, expected ${expected}`);
  try { return await response.json(); }
  catch { throw new LiveCheckError(`${stage}: invalid JSON response`); }
}
async function api(path, account, { method = 'GET', body, expected = 200, stage = 'API request' } = {}) {
  const headers = {};
  if (account?.token) headers.authorization = `Bearer ${account.token}`;
  const multipart = body instanceof FormData;
  if (body !== undefined && !multipart) headers['content-type'] = 'application/json';
  const response = await request(`${API}${path}`, { method, headers, ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }) }, stage);
  if (expected === 204) {
    check(response.status === 204, `${stage}: HTTP ${response.status}, expected 204`);
    return;
  }
  return jsonResponse(response, stage, expected);
}
async function step(name, fn) {
  await fn();
  console.log(`ok: ${name}`);
}
function fixtures() {
  const source = readFileSync(new URL('../../src/constants/demoAccounts.ts', import.meta.url), 'utf8');
  const rows = [...source.matchAll(/\{\s*name:\s*'([^']+)',\s*handle:\s*'([^']+)',\s*password:\s*'([^']*)'\s*\}/g)];
  return ['Brittany', 'Israa', 'Carter', 'Joshua', 'Devyn'].map(name => {
    const row = rows.find(match => match[1] === name);
    check(row?.[2] && row?.[3], `Missing public demo fixture for ${name}`);
    return { name, handle: row[2], password: row[3] };
  });
}
function hidden(html, name) {
  // The PDS's own form renderer uses double-quoted hidden name/value pairs.
  const hit = new RegExp(`name="${name}"\\s+value="([^"]*)"`).exec(html);
  check(hit, 'OAuth form is missing an expected hidden field');
  return hit[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
class Browser {
  cookies = new Map();
  async go(url, init = {}) {
    check(new URL(url).origin === PDS, 'OAuth browser was redirected outside the configured PDS');
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const response = await request(url, { ...init, headers: { ...(init.headers ?? {}), ...(cookie ? { cookie } : {}) } }, 'OAuth PDS');
    for (const value of response.headers.getSetCookie()) {
      const pair = value.split(';')[0];
      const i = pair.indexOf('=');
      if (i > 0) this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return { status: response.status, headers: response.headers, html: await response.text() };
  }
  post(path, values) {
    return this.go(`${PDS}${path}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(values) });
  }
  async follow(page) {
    for (let n = 0; n < 5 && page.status >= 300 && page.status < 400; n++) {
      const location = page.headers.get('location');
      check(location, 'OAuth PDS redirect is missing its destination');
      const destination = new URL(location, PDS);
      // Returning demo users may already have consented. Stop at the API boundary;
      // only login() may consume this callback, without forwarding PDS cookies.
      if (destination.origin === API && destination.pathname === '/auth/callback') return page;
      page = await this.go(destination.href);
    }
    return page;
  }
}
async function login(account) {
  const { authorizeUrl } = await api('/auth/login', undefined, { method: 'POST', body: { handle: account.handle, redirectUri: REDIRECT }, stage: 'Start OAuth login' });
  let authorize;
  try { authorize = new URL(authorizeUrl); } catch { throw new LiveCheckError('API did not return a valid OAuth URL'); }
  check(authorize.origin === PDS, 'API selected an unexpected OAuth server');
  const requestUri = authorize.searchParams.get('request_uri');
  check(requestUri, 'OAuth authorization URL is missing its request identifier');
  const resolved = await jsonResponse(await request(`${PDS}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(account.handle)}`, {}, 'Resolve demo account'), 'Resolve demo account');
  check(typeof resolved.did === 'string', 'Demo account DID resolution failed');
  const browser = new Browser();
  let page = await browser.follow(await browser.go(authorize.href));
  check(page.status === 200, `OAuth authorization page: HTTP ${page.status}`);
  if (page.html.includes('Choose an account')) page = await browser.follow(await browser.post('/oauth/authorize/select', { request_uri: requestUri, csrf: hidden(page.html, 'csrf'), did: '' }));
  if (page.html.includes('name="password"')) page = await browser.follow(await browser.post('/oauth/authorize/sign-in', {
    request_uri: requestUri, csrf: hidden(page.html, 'csrf'), identifier: account.handle, password: account.password, action: 'sign-in',
  }));
  let consent = page;
  if (page.status === 200) {
    check(page.html.includes('Authorize access'), 'OAuth consent page was not reached');
    consent = await browser.post('/oauth/authorize/consent', { request_uri: requestUri, csrf: hidden(page.html, 'csrf'), did: resolved.did, action: 'allow' });
  }
  check(consent.status === 303 || consent.status === 302, `OAuth consent: HTTP ${consent.status}`);
  let callback;
  try { callback = new URL(consent.headers.get('location')); } catch { throw new LiveCheckError('OAuth consent did not return an API callback'); }
  check(callback.origin === API && callback.pathname === '/auth/callback' && !callback.searchParams.has('error'), 'OAuth callback was rejected or had an unexpected destination');
  const finish = await request(callback.href, {}, 'Complete API OAuth login');
  check(finish.status === 302, `API OAuth callback: HTTP ${finish.status}`);
  let appRedirect;
  try { appRedirect = new URL(finish.headers.get('location')); } catch { throw new LiveCheckError('API callback did not return the native app destination'); }
  check(appRedirect.protocol === 'resolutionleague:' && appRedirect.host === 'auth', 'API callback selected an unexpected app destination');
  const token = appRedirect.searchParams.get('token');
  check(token && !appRedirect.searchParams.has('error'), 'API OAuth login did not issue a session');
  account.token = token;
  account.did = resolved.did;
  const me = await api('/me', account, { stage: 'Verify signed-in account' });
  check(me.did === account.did, 'API session belongs to an unexpected account');
  // Discard plaintext password as soon as the browser flow is complete.
  delete account.password;
}
async function until(at, stage) {
  const deadline = Date.parse(at);
  check(Number.isFinite(deadline), `${stage}: invalid phase deadline`);
  while (Date.now() < deadline + 500) await sleep(Math.min(30_000, deadline + 500 - Date.now()));
}
function checkinForm(goalId, name, period) {
  const form = new FormData();
  form.set('goalId', goalId);
  form.set('mood', 'onTrack');
  form.set('text', `${name}: made steady progress and showed up this week.`);
  if (period) form.set('period', period);
  form.append('links', 'https://resolutionleague.com');
  form.append('images', new Blob([PNG], { type: 'image/png' }), 'demo-progress.png');
  return form;
}
async function main() {
  if (!process.argv.includes('--confirm-demo-writes')) {
    console.log('This check creates persistent records for five public demo accounts. Run with --confirm-demo-writes to proceed.');
    process.exitCode = 2;
    return;
  }
  check(new URL(API).origin === API && new URL(API).protocol === 'https:', 'API_URL must be an HTTPS origin');
  check(new URL(PDS).origin === PDS && new URL(PDS).protocol === 'https:', 'PDS_URL must be an HTTPS origin');
  const health = await jsonResponse(await request(`${API}/health?detail=1`, {}, 'API health'), 'API health');
  check(health.mode === 'atproto', 'API is not serving real atproto mode');
  console.log('ok: deployed API is in real atproto mode');
  const accounts = fixtures();
  for (const account of accounts) await step(`OAuth sign-in for ${account.name}`, () => login(account));
  const members = accounts.slice(0, 4), owner = members[0], outsider = accounts[4];
  let created;
  await step('create persistent demo league', async () => {
    created = await api('/leagues', owner, { method: 'POST', expected: 201, stage: 'Create demo league', body: {
      name: 'Demo: Resolution League API', description: 'A real Space-backed league demonstrating goals, photo check-ins, voting, co-winners and awards.',
      duration: 'month', startsAt: new Date().toISOString(), mode: 'ownGoals', visibility: 'inviteOnly',
    } });
    check(typeof created.id === 'string', 'Created league did not include an ID');
    leagueId = created.id;
    console.log(`demo league ID: ${leagueId}`);
  });
  const code = new URL(created.inviteUrl).pathname.split('/').pop();
  check(code, 'Created league is missing an invite code');
  await step('public invite preview and three member joins', async () => {
    const preview = await api(`/invites/${encodeURIComponent(code)}`, undefined, { stage: 'Public invite preview' });
    check(preview.league.id === leagueId, 'Invite preview names an unexpected league');
    for (const member of members.slice(1)) await api(`/invites/${encodeURIComponent(code)}/join`, member, { method: 'POST', stage: 'Join demo league' });
  });
  const goals = [], checkins = [];
  await step('four weekly goals and photo check-ins', async () => {
    for (const member of members) {
      const goal = await api('/me/goals', member, { method: 'POST', expected: 201, stage: 'Set weekly goal', body: { period: 'weekly', text: `${member.name}: build a consistent habit`, private: false, leagueId } });
      goals.push(goal);
      checkins.push(await api(`/leagues/${leagueId}/rounds/1/checkin`, member, { method: 'POST', body: checkinForm(goal.id, member.name), expected: 201, stage: 'Submit photo check-in' }));
    }
    check(checkins.length === 4 && checkins.every(c => c.images.length === 1), 'Photo check-in response is incomplete');
  });
  await step('member photo reads and outsider photo denial', async () => {
    for (let i = 0; i < checkins.length; i++) {
      const image = new URL(checkins[i].images[0]);
      check(image.origin === API, 'Check-in photo URL points outside API');
      const response = await request(image.href, { headers: { authorization: `Bearer ${members[(i + 1) % members.length].token}` } }, 'Read another member photo');
      check(response.status === 200 && response.headers.get('content-type')?.startsWith('image/'), `Member photo read: HTTP ${response.status}`);
      check(Buffer.from(await response.arrayBuffer()).equals(PNG), 'Member photo differs from uploaded proof');
    }
    const denied = await request(checkins[0].images[0], { headers: { authorization: `Bearer ${outsider.token}` } }, 'Outsider photo check');
    check(denied.status === 403 || denied.status === 404, `Outsider photo access was not refused (HTTP ${denied.status})`);
    const noToken = await request(checkins[0].images[0], {}, 'Anonymous photo check');
    check(noToken.status === 401, `Anonymous photo access was not refused (HTTP ${noToken.status})`);
  });
  await step('private goal and private photo stay private', async () => {
    const goal = await api('/me/goals', owner, { method: 'POST', expected: 201, stage: 'Create private monthly goal', body: { period: 'monthly', private: true, text: 'Reflect on a month of consistent progress' } });
    const ownCheckin = await api('/me/checkins', owner, { method: 'POST', expected: 201, stage: 'Create private monthly check-in', body: checkinForm(goal.id, owner.name, 'monthly') });
    const denied = await request(`${API}/goals/${goal.id}`, { headers: { authorization: `Bearer ${members[1].token}` } }, 'Private goal denial');
    check(denied.status === 404, `Private goal was exposed (HTTP ${denied.status})`);
    const photo = await request(ownCheckin.images[0], { headers: { authorization: `Bearer ${members[1].token}` } }, 'Private photo denial');
    check(photo.status === 404, `Private photo was exposed (HTTP ${photo.status})`);
  });
  let schedule;
  await step('admin schedules a short demo vote', async () => {
    const now = Date.now();
    schedule = await api(`/leagues/${leagueId}/rounds/1/schedule`, owner, { method: 'PUT', stage: 'Set demo voting schedule', body: {
      checkinDueAt: new Date(now + 15_000).toISOString(), votingClosesAt: new Date(now + 60_000).toISOString(),
    } });
    const league = await api(`/leagues/${leagueId}`, owner, { stage: 'Verify demo league submissions' });
    check(league.members.length === 4 && league.submittedCount === 4, 'League page is missing members or submissions');
  });
  console.log('waiting for the scheduled voting phase');
  await until(schedule.votingOpensAt, 'Voting phase');
  await step('four secret ranked ballots', async () => {
    for (let i = 0; i < members.length; i++) {
      const before = await api(`/leagues/${leagueId}/rounds/1`, members[i], { stage: 'Read voting entries' });
      check(before.status === 'voting' && !('results' in before) && !('myVote' in before), 'Voting phase exposes premature results or another ballot');
      const ballot = { first: checkins[(i + 1) % 4].id, second: checkins[(i + 2) % 4].id, third: checkins[(i + 3) % 4].id };
      await api(`/leagues/${leagueId}/rounds/1/vote`, members[i], { method: 'POST', body: ballot, expected: 204, stage: 'Cast demo ballot' });
    }
    const detail = await api(`/leagues/${leagueId}/rounds/1`, owner, { stage: 'Verify ballot secrecy' });
    check(detail.ballotCount === 4 && detail.myVote && !('results' in detail), 'Ballots are incomplete or results were exposed before close');
  });
  console.log('waiting for the scheduled results phase');
  await until(schedule.votingClosesAt, 'Results phase');
  await step('closed results, four co-winners and standings', async () => {
    const detail = await api(`/leagues/${leagueId}/rounds/1`, owner, { stage: 'Read closed results' });
    check(detail.status === 'closed' && detail.results?.length === 4, 'Closed round is missing results');
    check(detail.results.every(row => row.points === 6 && row.place === 1), 'Cyclic ballots did not produce the expected four-way tie');
    const rounds = await api(`/leagues/${leagueId}/rounds`, owner, { stage: 'Read co-winners' });
    check(rounds[0].winners?.length === 4, 'Round list dropped tied co-winners');
    const standings = await api(`/leagues/${leagueId}/standings`, owner, { stage: 'Read closed standings' });
    check(standings.throughRound === 1 && standings.standings.length === 4 && standings.standings.every(row => row.points === 6 && row.rank === 1 && row.roundWins === 1), 'Standings did not reflect the closed tied round');
  });
  let award;
  await step('admin award and recipient profile', async () => {
    award = await api(`/leagues/${leagueId}/awards`, owner, { method: 'POST', expected: 201, stage: 'Create demo award', body: {
      subjectDid: members[1].did, title: 'Showed up for the team', description: 'Built momentum through a goal, a photo check-in and a thoughtful vote.',
    } });
    const profile = await api(`/profiles/${encodeURIComponent(members[1].did)}`, members[1], { stage: 'Read recipient profile' });
    check(profile.awards.some(a => a.id === award.id) && profile.leagues.some(l => l.id === leagueId), 'Recipient profile is missing the league or award');
    const outsiderProfile = await api(`/profiles/${encodeURIComponent(members[1].did)}`, outsider, { stage: 'Check profile privacy' });
    check(!outsiderProfile.leagues.some(l => l.id === leagueId) && !outsiderProfile.awards.some(a => a.id === award.id), 'Outsider profile exposed private league details');
  });
  console.log(JSON.stringify({ status: 'passed', leagueId, checkinIds: checkins.map(c => c.id), awardId: award.id, recordsKeptForDemo: true }));
}
main().catch(error => {
  console.error(error instanceof LiveCheckError ? `FAIL: ${error.message}` : 'FAIL: unexpected live-check failure; response details were suppressed');
  if (leagueId) console.error(`Partial demo records were kept. League ID: ${leagueId}`);
  process.exitCode = 1;
});
