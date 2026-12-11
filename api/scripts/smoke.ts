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

const scheduleStart = Date.parse('2028-01-03T00:00:00Z');
for (const [duration, count] of Object.entries({month:4, quarter:13, annual:52})) {
  const roundSchedules = Array.from({length:count}, (_,i)=>({
    checkinDueAt:new Date(scheduleStart+(7*i+4)*86400000).toISOString(),
    votingClosesAt:new Date(scheduleStart+(7*i+8)*86400000).toISOString(),
  }));
  const request = {name:'Schedule QA', description:'',duration,startsAt:new Date(scheduleStart).toISOString(),visibility:'inviteOnly',mode:'ownGoals'};
  const invalid = await call('POST','/leagues',{...request, roundSchedules:roundSchedules.slice(1)});
  expect('mock rejects partial '+duration, invalid.status===400);
  const made = await call('POST','/leagues',{...request, roundSchedules});
  const rounds = await call('GET','/leagues/'+made.json.id+'/rounds');
  expect('mock stores '+count+' deadlines', rounds.status===200 && rounds.json.length===count && rounds.json.every((r:any,i:number)=>r.checkinDueAt===roundSchedules[i].checkinDueAt && r.votingClosesAt===roundSchedules[i].votingClosesAt));
}

const login = await call('POST', '/auth/login', { handle: 'you.bsky.social', redirectUri: 'resolutionleague://auth' }, { 'content-type': 'application/json' });
expect('POST /auth/login', login.status === 200 && login.json.authorizeUrl, login.json);
const cb = await app.request(new URL(login.json.authorizeUrl).pathname + new URL(login.json.authorizeUrl).search);
expect('GET /auth/callback redirects with token', cb.status === 302 && (cb.headers.get('location') ?? '').includes('token='));
expect('401 without token', (await call('GET', '/leagues', undefined, {})).status === 401);

// Exercise the same login and callback as Expo so simultaneous devices retain distinct viewers.
async function demoSession(handle: string) {
  const login = await call('POST', '/auth/login', { handle, redirectUri: 'resolutionleague://auth' });
  const callback = await app.request(login.json.authorizeUrl);
  const token = new URL(callback.headers.get('location')!).searchParams.get('token');
  return { ...H, authorization: `Bearer ${token}` };
}
const brittany = await demoSession('brittany.demo.test');
const israa = await demoSession('israa.demo.test');
const carter = await demoSession('carter.demo.test');
const getAs = async (headers: typeof H, path: string) => (await call('GET', path, undefined, headers)).json;
const host = await getAs(brittany, '/me');
const upcoming = await getAs(brittany, '/leagues');
expect('Brittany hosts an upcoming league', host.displayName === 'Brittany' && upcoming.length === 1 && upcoming[0].round.status === 'upcoming');
const bookClub = await getAs(israa, '/leagues/demo-books');
expect('Israa has a weekly goal and a check-in due', bookClub.me.cta === 'checkin' && bookClub.me.weeklyGoal.text && bookClub.submittedCount === 2);
const walker = await getAs(carter, '/me');
const walkingProfile = await getAs(carter, `/profiles/${walker.did}`);
const walkingStandings = await getAs(carter, '/leagues/demo-walks/standings');
expect('Carter has finished all four rounds with a final rank and award', walker.displayName === 'Carter'
  && walkingProfile.leagues.some((l: any) => l.id === 'demo-walks' && l.status === 'finished' && l.finalRank > 0)
  && walkingProfile.awards.length === 1 && walkingStandings.throughRound === 4
  && walkingStandings.standings.some((row: any) => row.points > 0 && row.rank > 1));
expect('Brittany retains her session after the other sign-ins', (await getAs(brittany, '/me')).did === host.did);
expect('Empty weekly proof is rejected', (await call('POST', '/leagues/demo-books/rounds/1/checkin', { text: '  ', mood: 'onTrack' }, israa)).status === 400);
const demoSubmission = await call('POST', '/leagues/demo-books/rounds/1/checkin', { text: '', mood: 'onTrack', links: ['https://example.org/lunch-reading'] }, israa);
expect('Israa can complete her check-in using only a proof link', demoSubmission.status === 201 && demoSubmission.json.links[0] === 'https://example.org/lunch-reading' && (await getAs(israa, '/leagues/demo-books')).me.cta === 'done');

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
form.append('text', '');
form.append('images', new Blob(['x'], { type: 'image/jpeg' }), 'proof.jpg');
const mp = await app.request('/leagues/runclub/rounds/3/checkin', { method: 'POST', headers: { authorization: 'Bearer t' }, body: form });
const mpj = await mp.json() as any;
expect('multipart check-in with a photo', mp.status === 201 && mpj.images.length === 1 && mpj.text === '', mpj);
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
const personalMonth = await call('POST', '/me/goals', { period: 'monthly', private: true, text: 'Run a 10K' });
const pc = await call('POST', '/me/checkins', { period: 'monthly', goalId: personalMonth.json.id, text: 'Halfway to the 10K' });
expect('POST /me/checkins (private monthly)', pc.status === 201 && !pc.json.leagueId, pc.json);

const inv = await call('GET', '/invites/sunrise-sam', undefined, {});
expect('GET /invites/:code without auth', inv.status === 200 && inv.json.league.visibility === 'inviteOnly', inv.json);
const ji = await call('POST', '/invites/sunrise-sam/join');
expect('POST /invites/:code/join', ji.status === 200 && ji.json.leagueId === 'sunrise', ji.json);
const mi = await call('POST', '/leagues/reading/invites');
expect('POST /leagues/:id/invites', mi.status === 201 && mi.json.url, mi.json);
const jo = await call('POST', '/leagues/readingwinter/join');
expect('POST /leagues/:id/join (open)', jo.status === 200, jo.json);
expect('joining a league you are in is 409', (await call('POST', '/leagues/readingwinter/join')).status === 409);

const aw = await call('POST', '/leagues/writers27/awards', { subjectDid: 'did:plc:mockalex000000000000000', title: 'Most words' });
expect('POST award as admin', aw.status === 201, aw.json);
expect('POST award as non-admin is 403', (await call('POST', '/leagues/reading/awards', { subjectDid: 'did:plc:mockalex000000000000000', title: 'x' })).status === 403);

const prof = await call('GET', `/profiles/${me.json.did}`);
const fin = prof.json.leagues.find((l: any) => l.status === 'finished');
expect('GET /profiles/:did', prof.json.awards.length === 1 && fin?.finalRank, prof.json);

const th = await call('GET', '/themes');
expect('GET /themes includes the original and new ideas', ['reading', 'fitness', 'writing', 'cooking', 'outdoors', 'art', 'language', 'connection'].every(id => th.json.some((theme: { id: string }) => theme.id === id)));
const createLeague = {
  name: 'Reading together', description: 'A chapter a week.', duration: 'month',
  startsAt: new Date().toISOString(), mode: 'theme', themeId: 'reading', icon: 'reading', visibility: 'inviteOnly',
};
const cl = await call('POST', '/leagues', createLeague, brittany);
expect('create returns an app invite URL', cl.status === 201 && new URL(cl.json.inviteUrl).pathname.startsWith('/i/'));
const joinedId = cl.json.id;
const detail = await getAs(brittany, `/leagues/${joinedId}`);
expect('created league retains icon, theme and description', detail.icon === 'reading' && detail.theme.id === 'reading' && detail.description === createLeague.description);
const feed = await getAs(brittany, '/leagues');
expect('creator sees chosen icon on Home', feed.some((l: any) => l.id === joinedId && l.icon === 'reading'));
const createdCode = new URL(cl.json.inviteUrl).pathname.split('/').pop();
const newPreview = await call('GET', `/invites/${createdCode}`, undefined, {});
expect('public preview shows the chosen icon', newPreview.json.league.icon === 'reading' && newPreview.json.league.visibility === 'inviteOnly');
const openByRegular = await call('POST', '/leagues', { ...createLeague, visibility: 'open' }, brittany);
expect('regular account can create an open league', openByRegular.status === 201);
expect('another account can join the open league', (await call('POST', `/leagues/${openByRegular.json.id}/join`, undefined, israa)).status === 200);
expect('new private league excluded from discovery', !(await getAs(israa, '/leagues/open')).some((l: any) => l.id === joinedId));
expect('private league rejects direct join', (await call('POST', `/leagues/${joinedId}/join`, undefined, israa)).status === 403);
expect('a second demo account joins with the generated invite', (await call('POST', `/invites/${createdCode}/join`, undefined, israa)).json.leagueId === joinedId);
for (const period of ['monthly', 'annual']) {
  await call('POST', '/me/goals', { leagueId: joinedId, period, text: period + ' goal' }, brittany);
}
expect('monthly league returns the monthly member goal even alongside an annual goal',
  (await getAs(brittany, `/leagues/${joinedId}`)).me.leagueGoal?.text === 'monthly goal');
expect('member cannot rename the league', (await call('PATCH', `/leagues/${joinedId}`, { name: 'Unauthorized' }, israa)).status === 403);
expect('blank and overlong league names are rejected', (await call('PATCH', `/leagues/${joinedId}`, { name: '  ' }, brittany)).status === 400
  && (await call('PATCH', `/leagues/${joinedId}`, { name: 'x'.repeat(81) }, brittany)).status === 400);
expect('80 emoji graphemes are accepted', (await call('PATCH', `/leagues/${joinedId}`, { name: '🐈'.repeat(80) }, brittany)).status === 204);
expect('oversized UTF-8 name is rejected', (await call('PATCH', `/leagues/${joinedId}`, { name: '👨‍👩‍👧‍👦'.repeat(40) }, brittany)).status === 400);
expect('admin can rename the league', (await call('PATCH', `/leagues/${joinedId}`, { name: '  New book club  ' }, brittany)).status === 204);
expect('new name reaches details, member Home and invite preview', (await getAs(brittany, `/leagues/${joinedId}`)).name === 'New book club'
  && (await getAs(israa, '/leagues')).some((l: any) => l.id === joinedId && l.name === 'New book club')
  && (await getAs(israa, `/invites/${createdCode}`)).league.name === 'New book club');
expect('anonymous league deletion is rejected', (await call('DELETE', `/leagues/${joinedId}`, undefined, {})).status === 401);
expect('member cannot delete the league', (await call('DELETE', `/leagues/${joinedId}`, undefined, israa)).status === 403);
expect('rejected deletion preserves the league', (await getAs(brittany, `/leagues/${joinedId}`)).id === joinedId);
const removed = await call('DELETE', `/leagues/${joinedId}`, undefined, brittany);
expect('admin deletes disposable league with an empty 204', removed.status === 204 && removed.json === null);
expect('admin can retry deletion', (await call('DELETE', `/leagues/${joinedId}`, undefined, brittany)).status === 204);
expect('unknown league returns 404', (await call('DELETE', '/leagues/unknown-delete-test', undefined, brittany)).status === 404);
expect('deleted league disappears for its members', !(await getAs(israa, '/leagues')).some((l: any) => l.id === joinedId));
expect('deleted league and invite are unavailable', (await call('GET', `/leagues/${joinedId}`, undefined, brittany)).status === 404
  && (await call('GET', `/invites/${createdCode}`, undefined, {})).status === 404);
const { themeId: _themeId, ...ownGoal } = createLeague;
const own = await call('POST', '/leagues', { ...ownGoal, mode: 'ownGoals', icon: 'habit' }, carter);
expect('own-goal creation preserves independent icon', own.status === 201 && (await getAs(carter, `/leagues/${own.json.id}`)).icon === 'habit');
expect('theme cannot be attached to an own-goals league', (await call('POST', '/leagues', { ...createLeague, mode: 'ownGoals' }, carter)).status === 400);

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
const mockPhoto = await call('POST', '/me/checkins', { period: 'monthly', goalId: personalMonth.json.id, text: '', mockImageCount: 1 });
expect('Offline JSON photo proof retains an image', mockPhoto.status === 201 && mockPhoto.json.images.length === 1, mockPhoto.json);
const img = await app.request('/mock-images/1.svg');
expect('sample image', img.status === 200);

console.log(failures ? `\n${failures} failed` : '\nAll routes OK');
(globalThis as any).process.exit(failures ? 1 : 0);
