// Calls every route in the mock once and checks the flows from the mockups.
// Run: npm run smoke
import app from '../src/mock/app';

const H = { authorization: 'Bearer test', 'content-type': 'application/json' };
let failures = 0;
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = H) {
  const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json, res };
}
function expect(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + JSON.stringify(detail).slice(0, 300)}`);
}

const login = await call('POST', '/auth/login', { handle: 'you.bsky.social', redirectUri: 'resolutionleague://auth' }, { 'content-type': 'application/json' });
expect('POST /auth/login', login.status === 200 && login.json.authorizeUrl, login.json);
const cb = await app.request(new URL(login.json.authorizeUrl).pathname + new URL(login.json.authorizeUrl).search);
expect('GET /auth/callback redirects with token', cb.status === 302 && (cb.headers.get('location') ?? '').includes('token='));
expect('401 without token', (await call('GET', '/leagues', undefined, {})).status === 401);

const me = await call('GET', '/me');
expect('GET /me', me.status === 200 && me.json.handle === 'you.bsky.social', me.json);

const home = await call('GET', '/leagues');
const ctas = Object.fromEntries(home.json.map((l: any) => [l.id, `${l.cta}@${l.round.n}/${l.round.of}`]));
expect('GET /leagues: Reading=checkin wk3, Run Club=vote wk2, Writers=done', ctas.reading === 'checkin@3/13' && ctas.runclub === 'vote@2/4' && ctas.writers27 === 'done@1/52', ctas);

const open = await call('GET', '/leagues/open?duration=month');
expect('GET /leagues/open?duration=month', open.status === 200 && open.json.length > 0 && open.json.every((l: any) => l.duration === 'month'), open.json);

const league = await call('GET', '/leagues/reading');
expect('GET /leagues/:id', league.status === 200 && league.json.me.weeklyGoal?.text === 'Read 100 pages' && league.json.submittedCount === 3, league.json?.me);

const rounds = await call('GET', '/leagues/reading/rounds');
expect('GET /leagues/:id/rounds', rounds.json.length === 13 && rounds.json[0].status === 'closed' && rounds.json[0].winner, rounds.json?.[0]);

const r1 = await call('GET', '/leagues/reading/rounds/1');
expect('GET round 1 has results', r1.json.results?.length === 6 && r1.json.results[0].place === 1, r1.json?.results);
const r2 = await call('GET', '/leagues/reading/rounds/2');
expect('GET round 2 (voting) hides results, shows myVote', r2.json.status === 'voting' && !r2.json.results && r2.json.myVote, r2.json);

const ci = await call('POST', '/leagues/reading/rounds/3/checkin', { text: 'Read 104 pages', mood: 'onTrack', links: ['https://example.com/log'] });
expect('POST weekly check-in', ci.status === 201 && ci.json.isMine && ci.json.round === 3 && ci.json.mood === 'onTrack', ci.json);
expect('second check-in is 409', (await call('POST', '/leagues/reading/rounds/3/checkin', { text: 'again' })).status === 409);

const form = new FormData();
form.append('text', 'Two runs and a long one');
form.append('links', 'https://example.com/run');
form.append('images', new Blob(['x'], { type: 'image/jpeg' }), 'proof.jpg');
const mp = await app.request('/leagues/runclub/rounds/3/checkin', { method: 'POST', headers: { authorization: 'Bearer t' }, body: form });
const mpj = await mp.json() as any;
expect('multipart check-in with a photo', mp.status === 201 && mpj.images.length === 1 && mpj.links[0] === 'https://example.com/run', mpj);
expect('check-in on a finished round is 409', (await call('POST', '/leagues/reading/rounds/1/checkin', { text: 'late' })).status === 409);

const vr = await call('GET', '/leagues/runclub/rounds/2');
const others = vr.json.checkins.filter((x: any) => !x.isMine).map((x: any) => x.id);
const vote = await call('POST', '/leagues/runclub/rounds/2/vote', { first: others[0], second: others[1], third: others[2] });
expect('POST vote', vote.status === 204, vote.json);
const home2 = await call('GET', '/leagues');
expect('Run Club cta is done after voting and checking in', home2.json.find((l: any) => l.id === 'runclub').cta === 'done', home2.json.find((l: any) => l.id === 'runclub'));

const st = await call('GET', '/leagues/reading/standings');
expect('GET standings', st.json.throughRound === 1 && st.json.standings.length === 6, st.json);

const goals = await call('GET', '/me/goals?period=weekly');
expect('GET /me/goals weekly', goals.json.goals.length === 3 && goals.json.private.length === 1, goals.json);
const g = await call('POST', '/me/goals', { period: 'weekly', text: 'Read 120 pages', leagueId: 'reading', parentId: 'g1', private: false });
expect('POST /me/goals supersedes the old weekly goal', g.status === 201 && g.json.supersedes === 'g2', g.json);
const gd = await call('GET', '/goals/g5');
expect('GET /goals/:id has history', gd.json.history.length === 1 && gd.json.history[0].id === 'g5a', gd.json);
const pc = await call('POST', '/me/checkins', { period: 'monthly', goalId: 'g3', text: 'Halfway to the 10K' });
expect('POST /me/checkins (private monthly)', pc.status === 201 && !pc.json.leagueId, pc.json);

const inv = await call('GET', '/invites/sunrise-sam', undefined, {});
expect('GET /invites/:code without auth', inv.status === 200 && inv.json.league.visibility === 'inviteOnly', inv.json);
const ji = await call('POST', '/invites/sunrise-sam/join');
expect('POST /invites/:code/join', ji.status === 200 && ji.json.leagueId === 'sunrise', ji.json);
const mi = await call('POST', '/leagues/reading/invites');
expect('POST /leagues/:id/invites', mi.status === 201 && mi.json.url, mi.json);
const jo = await call('POST', '/leagues/readingwinter/join');
expect('POST /leagues/:id/join (open)', jo.status === 200, jo.json);
expect('joining a league you are in is 409', (await call('POST', '/leagues/reading/join')).status === 409);

const aw = await call('POST', '/leagues/writers27/awards', { subjectDid: 'did:plc:mockalex000000000000000', title: 'Most words' });
expect('POST award as admin', aw.status === 201, aw.json);
expect('POST award as non-admin is 403', (await call('POST', '/leagues/reading/awards', { subjectDid: 'did:plc:mockalex000000000000000', title: 'x' })).status === 403);

const prof = await call('GET', `/profiles/${me.json.did}`);
const fin = prof.json.leagues.find((l: any) => l.status === 'finished');
expect('GET /profiles/:did', prof.json.awards.length === 1 && fin?.finalRank, prof.json);

const th = await call('GET', '/themes');
expect('GET /themes', th.json.length === 3);
const cl = await call('POST', '/leagues', { name: 'Test', description: '', duration: 'month', startsAt: new Date().toISOString(), mode: 'theme', themeId: 'reading', visibility: 'open' });
expect('POST /leagues', cl.status === 201 && cl.json.inviteUrl, cl.json);

// Round schedule: the admin (writers27) picks times per round; others can't.
const w1 = await call('GET', '/leagues/writers27/rounds/1');
const day = 24 * 3600 * 1000;
const start = Date.parse(w1.json.startsAt);
const sched = { checkinDueAt: new Date(start + 5 * day).toISOString(), votingClosesAt: new Date(start + 8 * day).toISOString() };
const set = await call('PUT', '/leagues/writers27/rounds/1/schedule', sched);
expect('PUT round schedule as admin', set.status === 200 && set.json.customSchedule && set.json.checkinDueAt === sched.checkinDueAt, set.json);
const w1b = await call('GET', '/leagues/writers27/rounds/1');
expect('round detail reflects custom schedule', w1b.json.votingClosesAt === sched.votingClosesAt, w1b.json);
expect('schedule outside the round week is 400', (await call('PUT', '/leagues/writers27/rounds/1/schedule', { ...sched, checkinDueAt: new Date(start + 9 * day).toISOString() })).status === 400);
expect('schedule voting before check-in is 400', (await call('PUT', '/leagues/writers27/rounds/1/schedule', { checkinDueAt: sched.votingClosesAt, votingClosesAt: sched.checkinDueAt })).status === 400);
expect('PUT round schedule as non-admin is 403', (await call('PUT', '/leagues/reading/rounds/3/schedule', sched)).status === 403);
const img = await app.request('/mock-images/1.svg');
expect('sample image', img.status === 200);

console.log(failures ? `\n${failures} failed` : '\nAll routes OK');
(globalThis as any).process.exit(failures ? 1 : 0);
