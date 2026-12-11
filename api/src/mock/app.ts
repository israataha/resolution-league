import { readWeeklyProgress } from '../weekly-progress';
import { validLeagueTarget } from '../league-target-validation';
import { validLeagueName } from '../league-name';
// Mock implementation of every route in src/contract.ts, backed by src/mock/data.ts.
// Swap these handlers for Spaces-backed ones one route at a time.

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Context } from 'hono';
import type * as C from '../contract';
import * as D from './data';
import * as R from '../rounds';

let nextLeagueNumber = 1;
const app = new Hono();
app.use('*', cors());

// ---------- helpers ----------

const err = (c: Context, status: 400 | 401 | 403 | 404 | 409, error: C.ApiError['error'], message: string) =>
  c.json<C.ApiError>({ error, message }, status);

/** Rehearsal tokens identify a fixture. Other mock tokens keep the default sample identity. */
function viewer(c: Context): string | null {
  const auth = c.req.header('authorization') ?? '';
  if (!auth.startsWith('Bearer ') || auth.length <= 7) return null;
  return D.demoPeople.find(actor => auth === `Bearer mock-session:${actor.handle}`)?.did ?? D.ME_DID;
}

const ACTOR_URI = (did: string, col: string, rkey: string) => `at://${did}/com.resolutionleague.${col}/${rkey}`;
const person = (did: string): C.Actor => D.people[did] ?? { did, handle: did };
const leagueById = (id: string) => D.leagues.find((l) => l.id === id);
const leagueRef = (l: D.MockLeague): C.LeagueRef => ({ id: l.id, name: l.name });
const absolute = (c: Context, u: string) => (u.startsWith('/') ? new URL(u, c.req.url).toString() : u);

function toGoal(g: D.MockGoal): C.Goal {
  const l = g.leagueId ? leagueById(g.leagueId) : undefined;
  const parent = g.parentId ? D.goals.find((x) => x.id === g.parentId) : undefined;
  return {
    id: g.id,
    uri: ACTOR_URI(g.owner, 'goal', g.id),
    period: g.period,
    text: g.text,
    category: g.category,
    private: !g.leagueId,
    league: l ? leagueRef(l) : undefined,
    startsAt: D.iso(g.startsAt),
    endsAt: g.endsAt ? D.iso(g.endsAt) : undefined,
    isCurrent: !g.endsAt,
    supersedes: g.supersedes,
    parent: parent ? { id: parent.id, period: parent.period, text: parent.text } : undefined,
  };
}

const currentGoal = (owner: string, leagueId: string | undefined, period: C.Period) =>
  D.goals.find((g) => g.owner === owner && g.leagueId === leagueId && g.period === period && !g.endsAt);

function toCheckin(c: Context, x: D.MockCheckin, me: string): C.Checkin {
  const g = D.goals.find((y) => y.id === x.goalId);
  return {
    id: x.id,
    uri: ACTOR_URI(x.author, 'checkin', x.id),
    author: person(x.author),
    period: x.period,
    leagueId: x.leagueId,
    round: x.round,
    goal: { id: x.goalId, text: g?.text ?? '' },
    progress: x.progress,
    mood: x.mood,
    text: x.text,
    links: x.links,
    images: x.images.map((u) => absolute(c, u)),
    createdAt: D.iso(x.createdAt),
    isMine: x.author === me,
  };
}

const roundCheckins = (leagueId: string, n: number) =>
  D.checkins.filter((x) => x.leagueId === leagueId && x.round === n && x.period === 'weekly');
const myBallot = (leagueId: string, n: number, me: string) =>
  D.ballots.find((b) => b.leagueId === leagueId && b.round === n && b.voter === me);

const roundBallots = (leagueId: string, n: number) =>
  D.ballots.filter((b) => b.leagueId === leagueId && b.round === n);

function results(leagueId: string, n: number): C.RoundResult[] {
  const checkins = roundCheckins(leagueId, n).map((x) => ({ id: x.id, author: x.author, createdAt: x.createdAt }));
  return R.scoreRound(checkins, roundBallots(leagueId, n)).map((r) => ({
    checkinId: r.checkinId,
    author: person(r.authorDid),
    points: r.points,
    place: r.place,
  }));
}

/** Which round the next action is about, and what it is. */
function nextAction(l: D.MockLeague, me: string): { cta: C.Cta; n: number } {
  return R.nextAction(
    D.rounds(l).map((r) => ({
      n: r.n,
      status: r.status,
      checkinAuthors: roundCheckins(l.id, r.n).map((x) => x.author),
      iVoted: !!myBallot(l.id, r.n, me),
    })),
    me,
  );
}

function standings(l: D.MockLeague) {
  const closed = D.rounds(l).filter((r) => r.status === 'closed');
  const s = R.computeStandings(
    l.members,
    closed.map((r) => ({
      n: r.n,
      results: R.scoreRound(
        roundCheckins(l.id, r.n).map((x) => ({ id: x.id, author: x.author, createdAt: x.createdAt })),
        roundBallots(l.id, r.n),
      ),
    })),
  );
  const rows = s.rows.map((r) => ({ actor: person(r.did), points: r.points, rank: r.rank, roundWins: r.roundWins }));
  return { throughRound: s.throughRound, rows };
}

function summary(l: D.MockLeague, me: string): C.LeagueSummary {
  const next = nextAction(l, me);
  return {
    id: l.id,
    name: l.name,
    icon: l.icon,
    duration: l.duration,
    mode: l.mode,
    theme: l.theme && { ...l.theme, sharedGoal: l.sharedGoal ?? l.theme.sharedGoal },
    sharedGoal: l.sharedGoal,
    memberCount: l.members.length,
    round: D.round(l, next.n),
    cta: next.cta,
  };
}

const isFinished = (l: D.MockLeague) => D.rounds(l).every((r) => r.status === 'closed');

async function readCheckinForm(c: Context) {
  const ct = c.req.header('content-type') ?? '';
  if (ct.includes('application/json')) {
    const b = await c.req.json<Record<string, unknown>>();
    const count = b.mockImageCount;
    const imageCount = typeof count === 'number' && Number.isInteger(count) && count >= 0 && count <= 4 ? count : 0;
    return { fields: b, imageCount };
  }
  const form = await c.req.parseBody({ all: true });
  const imgs = form['images'];
  const imageCount = Array.isArray(imgs) ? imgs.length : imgs ? 1 : 0;
  const links = form['links'];
  return {
    fields: { ...form, links: Array.isArray(links) ? links : links ? [links] : [] } as Record<string, unknown>,
    imageCount,
  };
}

function checkinProof(fields: Record<string, unknown>, imageCount: number, weekly: boolean) {
  const text = typeof fields.text === 'string' ? fields.text.trim() : '';
  const links = Array.isArray(fields.links) ? fields.links.filter((link): link is string => typeof link === 'string' && !!link.trim()) : [];
  const progress = readWeeklyProgress(fields.progress);
  if (fields.progress !== undefined && (!weekly || !progress)) return null;
  return text || links.length || imageCount || progress ? { text, links, progress } : null;
}

const MOODS = ['onTrack', 'mixed', 'offTrack'] as const;
const asMood = (v: unknown) => (MOODS as readonly unknown[]).includes(v) ? (v as C.Mood) : undefined;

// ---------- auth ----------

app.post('/auth/login', async (c) => {
  const body = await c.req.json<C.LoginRequest>().catch(() => null);
  if (!body?.handle || !body.redirectUri) return err(c, 400, 'invalid_request', 'handle and redirectUri are required');
  const url = new URL('/auth/callback', c.req.url);
  url.searchParams.set('redirect', body.redirectUri);
  const demo = D.demoPeople.find(actor => actor.handle === String(body.handle).trim().toLowerCase().replace(/^@/, ''));
  if (demo) url.searchParams.set('demo', demo.handle);
  return c.json<C.LoginResponse>({ authorizeUrl: url.toString() });
});

app.get('/auth/callback', (c) => {
  const redirect = c.req.query('redirect') ?? 'resolutionleague://auth';
  const to = new URL(redirect);
  const demo = D.demoPeople.find(actor => actor.handle === c.req.query('demo'));
  to.searchParams.set('token', demo ? `mock-session:${demo.handle}` : 'mock-session-token');
  return c.redirect(to.toString(), 302);
});

app.post('/auth/logout', (c) => c.body(null, 204));

// Everything below needs a session, except GET /invites/:code and the sample images.
app.use('*', async (c, next) => {
  const p = new URL(c.req.url).pathname;
  const open = (c.req.method === 'GET' && p.startsWith('/invites/')) || p.startsWith('/mock-images/') || p === '/';
  if (!open && !viewer(c)) return err(c, 401, 'unauthorized', 'Send Authorization: Bearer <token>. Any token works in the mock.');
  await next();
});

app.get('/', (c) => c.json({ name: 'Resolution League mock API', contract: 'src/contract.ts' }));

app.get('/me', (c) => c.json<C.MeResponse>(person(viewer(c)!)));

// ---------- leagues ----------

app.get('/leagues', (c) => {
  const me = viewer(c)!;
  const mine = D.leagues.filter((l) => l.members.includes(me) && !isFinished(l));
  return c.json<C.ListMyLeaguesResponse>(mine.map((l) => summary(l, me)));
});

app.get('/me/groups/upcoming-leagues', (c) => c.json<C.UpcomingGroupLeaguesResponse>({ configured: false, groups: [] }));

app.get('/leagues/open', (c) => {
  const me = viewer(c)!;
  const q = (c.req.query('q') ?? '').toLowerCase();
  const duration = c.req.query('duration') as C.Duration | undefined;
  const list = D.leagues.filter(
    (l) =>
      l.visibility === 'open' &&
      !l.members.includes(me) &&
      !isFinished(l) &&
      (!duration || l.duration === duration) &&
      (!q || l.name.toLowerCase().includes(q) || (l.theme?.name.toLowerCase().includes(q) ?? false)),
  );
  return c.json<C.ListOpenLeaguesResponse>(
    list.map((l) => ({
      id: l.id,
      name: l.name,
      icon: l.icon,
      duration: l.duration,
      mode: l.mode,
      theme: l.theme && { ...l.theme, sharedGoal: l.sharedGoal ?? l.theme.sharedGoal },
      sharedGoal: l.sharedGoal,
      memberCount: l.members.length,
      startsAt: D.iso(l.startsAt),
    })),
  );
});

app.get('/themes', (c) => c.json<C.ListThemesResponse>(D.themes));

app.post('/leagues', async (c) => {
  const me = viewer(c)!;
  const b = await c.req.json<C.CreateLeagueRequest>().catch(() => null);
  if (typeof b?.name !== 'string' || !b.name.trim() || typeof b.description !== 'string')
    return err(c, 400, 'invalid_request', 'A league name and description field are required.');
  if (!['month', 'quarter', 'annual'].includes(b.duration) || !['theme', 'ownGoals'].includes(b.mode) || !['inviteOnly', 'open'].includes(b.visibility))
    return err(c, 400, 'invalid_request', 'Unknown duration, goal mode or visibility.');
  if (b.icon !== undefined && (typeof b.icon !== 'string' || !b.icon.trim() || new TextEncoder().encode(b.icon.trim()).length > 64))
    return err(c, 400, 'invalid_request', 'An icon must be nonempty and at most 64 bytes.');
  const start = Date.parse(b.startsAt);
  if (!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(b.startsAt) || !Number.isFinite(start) || start + D.roundCountFor[b.duration] * R.WEEK <= D.NOW)
    return err(c, 400, 'invalid_request', 'Use a timestamp with a timezone for a league that has not ended.');
  if (b.mode === 'ownGoals' && (b.themeId !== undefined || b.sharedGoal !== undefined)) return err(c, 400, 'invalid_request', 'An own-goals league cannot set a theme or league target.');
  const theme = b.themeId ? D.themes.find((t) => t.id === b.themeId) : undefined;
  if (b.mode === 'theme' && !theme) return err(c, 400, 'invalid_request', 'themeId must be one of GET /themes');
  if (b.sharedGoal !== undefined && !validLeagueTarget(b.sharedGoal)) return err(c, 400, 'invalid_request', 'Enter a valid league target.');
  const parsed = R.creationSchedules({ startsAt: start, duration: b.duration }, b.roundSchedules, D.NOW);
  if (!parsed.ok) return err(c, 400, 'invalid_request', parsed.message);
  const id = `l${Date.now().toString(36)}-${nextLeagueNumber++}`;
  D.leagues.push({
    id,
    name: b.name.trim(),
    description: b.description.trim(),
    icon: b.icon?.trim(),
    duration: b.duration,
    mode: b.mode,
    theme,
    sharedGoal: theme ? b.sharedGoal?.trim() ?? theme.sharedGoals?.[b.duration] ?? theme.sharedGoal : undefined,
    visibility: b.visibility,
    startsAt: start,
    admin: me,
    members: [me],
  });
  parsed.schedules.forEach((schedule, index) => D.schedules.set(`${id}:${index + 1}`, schedule));
  const code = `${id}-invite`;
  D.invites.push({ code, leagueId: id, createdBy: me });
  return c.json<C.CreateLeagueResponse>({ id, inviteUrl: `https://resolutionleague.com/i/${code}` }, 201);
});

app.patch('/leagues/:id', async (c) => {
  const r = memberLeague(c);
  if (r.error) return r.error;
  const { l, me } = r;
  if (l.admin !== me) return err(c, 403, 'forbidden', 'Only the league admin can update this league');
  const body = await c.req.json().catch(() => null);
  if (!body || (body.name === undefined && body.sharedGoal === undefined)) return err(c, 400, 'invalid_request', 'Provide a league name or target.');
  if (body.name !== undefined && (typeof body.name !== 'string' || !validLeagueName(body.name))) return err(c, 400, 'invalid_request', 'Enter a league name of 1 to 80 characters.');
  if (body.sharedGoal !== undefined && (l.mode !== 'theme' || !validLeagueTarget(body.sharedGoal))) return err(c, 400, 'invalid_request', 'Enter a valid themed league target.');
  if (body.name !== undefined) l.name = body.name.trim();
  if (body.sharedGoal !== undefined) l.sharedGoal = body.sharedGoal.trim();
  return c.body(null, 204);
});

const deletedLeagueAdmins = new Map<string, string>();

app.delete('/leagues/:id', (c) => {
  if (deletedLeagueAdmins.get(c.req.param('id')) === viewer(c)) return c.body(null, 204);
  const r = memberLeague(c);
  if (r.error) return r.error;
  const { l, me } = r;
  if (l.admin !== me) return err(c, 403, 'forbidden', 'Only the league admin can delete this league');
  for (const rows of [D.goals, D.checkins, D.ballots, D.invites, D.awards]) {
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i].leagueId === l.id) rows.splice(i, 1);
    }
  }
  for (const key of D.schedules.keys()) {
    if (key.startsWith(`${l.id}:`)) D.schedules.delete(key);
  }
  deletedLeagueAdmins.set(l.id, me);
  D.leagues.splice(D.leagues.indexOf(l), 1);
  return c.body(null, 204);
});

app.get('/leagues/:id', (c) => {
  const me = viewer(c)!;
  const l = leagueById(c.req.param('id'));
  if (!l) return err(c, 404, 'not_found', 'No such league');
  if (!l.members.includes(me)) return err(c, 403, 'forbidden', 'Not a member');
  const cur = D.currentRoundN(l);
  const period = { month: 'monthly', quarter: 'quarterly', annual: 'annual' } as const;
  const leagueGoal = currentGoal(me, l.id, period[l.duration]);
  const weekly = currentGoal(me, l.id, 'weekly');
  const submittedBy = new Set(roundCheckins(l.id, cur).map((x) => x.author));
  const body: C.LeagueDetail = {
    id: l.id,
    uri: ACTOR_URI(l.admin, 'league', l.id),
    name: l.name,
    icon: l.icon,
    description: l.description,
    duration: l.duration,
    mode: l.mode,
    theme: l.theme && { ...l.theme, sharedGoal: l.sharedGoal ?? l.theme.sharedGoal },
    sharedGoal: l.sharedGoal,
    visibility: l.visibility,
    startsAt: D.iso(l.startsAt),
    endsAt: D.iso(l.startsAt + D.roundCountFor[l.duration] * 7 * 86400000),
    admin: person(l.admin),
    isAdmin: l.admin === me,
    round: D.round(l, cur),
    me: {
      leagueGoal: leagueGoal ? toGoal(leagueGoal) : undefined,
      weeklyGoal: weekly ? toGoal(weekly) : undefined,
      cta: nextAction(l, me).cta,
    },
    members: l.members.map((did) => {
      const g = currentGoal(did, l.id, 'weekly');
      return { actor: person(did), weeklyGoal: g ? { id: g.id, text: g.text } : undefined, submitted: submittedBy.has(did) };
    }),
    submittedCount: submittedBy.size,
  };
  return c.json(body);
});

function join(c: Context, l: D.MockLeague, me: string) {
  if (l.members.includes(me)) return err(c, 409, 'conflict', 'Already a member');
  l.members.push(me);
  return c.json<C.JoinResponse>({ leagueId: l.id, membershipUri: ACTOR_URI(me, 'membership', l.id) });
}

app.post('/leagues/:id/join', (c) => {
  const l = leagueById(c.req.param('id'));
  if (!l) return err(c, 404, 'not_found', 'No such league');
  if (l.visibility !== 'open') return err(c, 403, 'forbidden', 'This league is invite-only');
  return join(c, l, viewer(c)!);
});

// ---------- invites ----------

app.post('/leagues/:id/invites', (c) => {
  const me = viewer(c)!;
  const l = leagueById(c.req.param('id'));
  if (!l) return err(c, 404, 'not_found', 'No such league');
  if (!l.members.includes(me)) return err(c, 403, 'forbidden', 'Only members can invite');
  const code = `${l.id}-${Math.random().toString(36).slice(2, 8)}`;
  D.invites.push({ code, leagueId: l.id, createdBy: me });
  return c.json<C.CreateInviteResponse>({ code, url: `https://resolutionleague.com/i/${code}` }, 201);
});

app.get('/invites/:code', (c) => {
  const inv = D.invites.find((i) => i.code === c.req.param('code'));
  const l = inv && leagueById(inv.leagueId);
  if (!inv || !l) return err(c, 404, 'not_found', 'This invite link is not valid');
  return c.json<C.InvitePreview>({
    code: inv.code,
    invitedBy: person(inv.createdBy),
    league: {
      id: l.id,
      name: l.name,
      icon: l.icon,
      duration: l.duration,
      mode: l.mode,
      theme: l.theme && { ...l.theme, sharedGoal: l.sharedGoal ?? l.theme.sharedGoal },
      sharedGoal: l.sharedGoal,
      visibility: l.visibility,
      startsAt: D.iso(l.startsAt),
      roundCount: D.roundCountFor[l.duration],
      memberCount: l.members.length,
      members: l.members.slice(0, 5).map(person),
    },
  });
});

app.post('/invites/:code/join', (c) => {
  const inv = D.invites.find((i) => i.code === c.req.param('code'));
  const l = inv && leagueById(inv.leagueId);
  if (!inv || !l) return err(c, 404, 'not_found', 'This invite link is not valid');
  return join(c, l, viewer(c)!);
});

// ---------- rounds, check-ins, voting ----------

function memberLeague(c: Context) {
  const me = viewer(c)!;
  const l = leagueById(c.req.param('id') ?? '');
  if (!l) return { error: err(c, 404, 'not_found', 'No such league') };
  if (!l.members.includes(me)) return { error: err(c, 403, 'forbidden', 'Not a member of this league') };
  return { l, me };
}

app.get('/leagues/:id/rounds', (c) => {
  const r = memberLeague(c);
  if (r.error) return r.error;
  const { l } = r;
  return c.json<C.ListRoundsResponse>(
    D.rounds(l).map((x) => {
      const res = x.status === 'closed' ? results(l.id, x.n) : [];
      return {
        n: x.n,
        status: x.status,
        startsAt: x.startsAt,
        checkinDueAt: x.checkinDueAt,
        votingClosesAt: x.votingClosesAt,
        checkinCount: roundCheckins(l.id, x.n).length,
        winner: res[0]?.points ? res[0].author : undefined,
        winners: res.filter((r) => r.place === 1 && r.points > 0).map((r) => r.author),
      };
    }),
  );
});

app.get('/leagues/:id/rounds/:n', (c) => {
  const r = memberLeague(c);
  if (r.error) return r.error;
  const { l, me } = r;
  const n = Number(c.req.param('n'));
  if (!Number.isInteger(n) || n < 1 || n > D.roundCountFor[l.duration]) return err(c, 404, 'not_found', 'No such round');
  const info = D.round(l, n);
  const mine = myBallot(l.id, n, me);
  return c.json<C.RoundDetail>({
    league: leagueRef(l),
    n,
    of: info.of,
    status: info.status,
    startsAt: info.startsAt,
    checkinDueAt: info.checkinDueAt,
    votingOpensAt: info.votingOpensAt,
    votingClosesAt: info.votingClosesAt,
    checkins: roundCheckins(l.id, n).map((x) => toCheckin(c, x, me)),
    ballotCount: D.ballots.filter((b) => b.leagueId === l.id && b.round === n).length,
    myVote: mine ? { first: mine.first, second: mine.second, third: mine.third } : undefined,
    results: info.status === 'closed' ? results(l.id, n) : undefined,
  });
});

app.put('/leagues/:id/rounds/:n/schedule', async (c) => {
  const r = memberLeague(c);
  if (r.error) return r.error;
  const { l, me } = r;
  if (l.admin !== me) return err(c, 403, 'forbidden', 'Only the league admin can set the round schedule');
  const n = Number(c.req.param('n'));
  if (!Number.isInteger(n) || n < 1 || n > D.roundCountFor[l.duration]) return err(c, 404, 'not_found', 'No such round');
  const b = await c.req.json<C.SetRoundScheduleRequest>().catch(() => null);
  const v = R.validateSchedule(l, n, D.schedules.get(`${l.id}:${n}`), b, D.NOW);
  if (!v.ok) return err(c, v.code === 'round_closed' ? 409 : 400, v.code, v.message);
  D.schedules.set(`${l.id}:${n}`, { checkinDueAt: v.checkinDueAt, votingClosesAt: v.votingClosesAt });
  return c.json<C.SetRoundScheduleResponse>(D.round(l, n));
});

app.post('/leagues/:id/rounds/:n/checkin', async (c) => {
  const r = memberLeague(c);
  if (r.error) return r.error;
  const { l, me } = r;
  const n = Number(c.req.param('n'));
  const info = n >= 1 && n <= D.roundCountFor[l.duration] ? D.round(l, n) : undefined;
  if (!info) return err(c, 404, 'not_found', 'No such round');
  if (info.status !== 'checkin') return err(c, 409, 'round_closed', `Round ${n} is not taking check-ins (${info.status})`);
  if (roundCheckins(l.id, n).some((x) => x.author === me)) return err(c, 409, 'conflict', 'Already checked in this round');
  const { fields, imageCount } = await readCheckinForm(c);
  const goalId = String(fields.goalId ?? currentGoal(me, l.id, 'weekly')?.id ?? '');
  const proof = checkinProof(fields, imageCount, true);
  if (!proof) return err(c, 400, 'invalid_request', 'Add text, a link, or a photo.');
  const x: D.MockCheckin = {
    id: D.nextCheckinId(),
    author: me,
    leagueId: l.id,
    period: 'weekly',
    round: n,
    goalId,
    mood: asMood(fields.mood),
    ...proof,
    images: Array.from({ length: imageCount }, (_, i) => `/mock-images/${i % 4}.svg`),
    createdAt: Date.now(),
  };
  D.checkins.push(x);
  return c.json<C.Checkin>(toCheckin(c, x, me), 201);
});

app.post('/leagues/:id/rounds/:n/vote', async (c) => {
  const r = memberLeague(c);
  if (r.error) return r.error;
  const { l, me } = r;
  const n = Number(c.req.param('n'));
  const info = n >= 1 && n <= D.roundCountFor[l.duration] ? D.round(l, n) : undefined;
  if (!info) return err(c, 404, 'not_found', 'No such round');
  const b = await c.req.json<C.VoteRequest>().catch(() => null);
  const v = R.validateBallot({
    body: b,
    voter: me,
    status: info.status,
    checkins: roundCheckins(l.id, n),
    alreadyVoted: !!myBallot(l.id, n, me),
  });
  if (!v.ok) return err(c, v.code === 'invalid_request' ? 400 : 409, v.code, v.message);
  D.ballots.push({ leagueId: l.id, round: n, voter: me, first: v.first, second: v.second, third: v.third });
  return c.body(null, 204);
});

app.get('/leagues/:id/standings', (c) => {
  const r = memberLeague(c);
  if (r.error) return r.error;
  const { l } = r;
  const s = standings(l);
  return c.json<C.StandingsResponse>({
    league: leagueRef(l),
    throughRound: s.throughRound,
    scoring: { first: 3, second: 2, third: 1 },
    standings: s.rows,
  });
});

// ---------- goals ----------

function periodRange(period: C.Period): { start: number; end: number } {
  const now = new Date(D.NOW);
  if (period === 'weekly') return { start: D.MONDAY, end: D.MONDAY + 7 * 86400000 - 1 };
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  if (period === 'monthly') return { start: Date.UTC(y, m, 1), end: Date.UTC(y, m + 1, 1) - 1 };
  if (period === 'quarterly') {
    const q = Math.floor(m / 3) * 3;
    return { start: Date.UTC(y, q, 1), end: Date.UTC(y, q + 3, 1) - 1 };
  }
  return { start: Date.UTC(y, 0, 1), end: Date.UTC(y + 1, 0, 1) - 1 };
}

app.get('/me/goals', (c) => {
  const me = viewer(c)!;
  const period = (c.req.query('period') ?? 'weekly') as C.Period;
  if (!['weekly', 'monthly', 'quarterly', 'annual'].includes(period))
    return err(c, 400, 'invalid_request', 'period must be weekly, monthly, quarterly or annual');
  const range = periodRange(period);
  const items: C.GoalsViewItem[] = [];
  for (const l of D.leagues.filter((x) => x.members.includes(me) && !isFinished(x))) {
    const g = currentGoal(me, l.id, period);
    if (!g) continue;
    const cur = D.currentRoundN(l);
    const info = D.round(l, cur);
    const checkedIn =
      period === 'weekly'
        ? roundCheckins(l.id, cur).some((x) => x.author === me)
        : D.checkins.some((x) => x.goalId === g.id && x.createdAt >= range.start && x.createdAt <= range.end);
    items.push({
      goal: toGoal(g),
      league: { ...leagueRef(l), round: { n: cur, of: info.of } },
      checkedIn,
      cta:
        period === 'weekly' && !checkedIn && info.status === 'checkin'
          ? { type: 'weeklyCheckin', leagueId: l.id, round: cur, dueAt: info.checkinDueAt }
          : undefined,
    });
  }
  const priv = D.goals.filter((g) => g.owner === me && !g.leagueId && g.period === period && !g.endsAt).map(toGoal);
  return c.json<C.GoalsViewResponse>({
    period,
    range: { start: D.iso(range.start), end: D.iso(range.end) },
    goals: items,
    private: priv,
  });
});

app.post('/me/goals', async (c) => {
  const me = viewer(c)!;
  const b = await c.req.json<C.CreateGoalRequest>().catch(() => null);
  if (!b?.period || !b.text) return err(c, 400, 'invalid_request', 'period and text are required');
  if (!b.private && !b.leagueId) return err(c, 400, 'invalid_request', 'leagueId is required unless private is true');
  if (b.leagueId && !leagueById(b.leagueId)?.members.includes(me)) return err(c, 403, 'forbidden', 'Not a member of that league');
  const leagueId = b.private ? undefined : b.leagueId;
  const old = currentGoal(me, leagueId, b.period);
  const now = Date.now();
  if (old) old.endsAt = now;
  const g: D.MockGoal = {
    id: D.nextGoalId(),
    owner: me,
    leagueId,
    period: b.period,
    text: b.text,
    category: b.category,
    startsAt: now,
    supersedes: old?.id,
    parentId: b.parentId,
  };
  D.goals.push(g);
  return c.json<C.CreateGoalResponse>(toGoal(g), 201);
});

app.get('/goals/:id', (c) => {
  const me = viewer(c)!;
  const g = D.goals.find((x) => x.id === c.req.param('id'));
  if (!g) return err(c, 404, 'not_found', 'No such goal');
  const l = g.leagueId ? leagueById(g.leagueId) : undefined;
  if (g.owner !== me && !(l && l.members.includes(me))) return err(c, 403, 'forbidden', 'Not your goal');
  const history: C.Goal[] = [];
  let prev = g.supersedes ? D.goals.find((x) => x.id === g.supersedes) : undefined;
  while (prev) {
    history.push(toGoal(prev));
    prev = prev.supersedes ? D.goals.find((x) => x.id === prev!.supersedes) : undefined;
  }
  const ids = new Set([g.id, ...history.map((h) => h.id)]);
  // Check-ins made against this goal, its earlier versions, or goals below it
  const childIds = new Set(D.goals.filter((x) => x.parentId && ids.has(x.parentId)).map((x) => x.id));
  const list = D.checkins
    .filter((x) => ids.has(x.goalId) || childIds.has(x.goalId))
    .filter((x) => x.author === me || x.leagueId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((x) => toCheckin(c, x, me));
  return c.json<C.GoalDetailResponse>({ goal: toGoal(g), history, checkins: list });
});

app.post('/me/checkins', async (c) => {
  const me = viewer(c)!;
  const { fields, imageCount } = await readCheckinForm(c);
  const period = fields.period as C.PrivateCheckinFields['period'];
  if (!['weekly', 'monthly', 'quarterly'].includes(period)) return err(c, 400, 'invalid_request', 'Invalid private check-in period.');
  const g = D.goals.find((x) => x.id === fields.goalId && x.owner === me);
  if (!g || g.leagueId || g.endsAt || g.period !== period) return err(c, 400, 'invalid_request', 'Choose your current private goal for this period.');
  const proof = checkinProof(fields, imageCount, period === 'weekly');
  if (!proof) return err(c, 400, 'invalid_request', 'Add valid weekly progress, text, a link, or a photo.');
  const x: D.MockCheckin = {
    id: D.nextCheckinId(),
    author: me,
    period,
    goalId: g.id,
    mood: asMood(fields.mood),
    ...proof,
    images: Array.from({ length: imageCount }, (_, i) => `/mock-images/${i % 4}.svg`),
    createdAt: Date.now(),
  };
  D.checkins.push(x);
  return c.json<C.Checkin>(toCheckin(c, x, me), 201);
});

// ---------- awards and profiles ----------

function toAward(a: D.MockAward): C.Award {
  const l = leagueById(a.leagueId)!;
  return {
    id: a.id,
    uri: ACTOR_URI(l.admin, 'award', a.id),
    title: a.title,
    description: a.description,
    subject: person(a.subject),
    league: leagueRef(l),
    awardedAt: D.iso(a.awardedAt),
  };
}

app.post('/leagues/:id/awards', async (c) => {
  const r = memberLeague(c);
  if (r.error) return r.error;
  const { l, me } = r;
  if (l.admin !== me) return err(c, 403, 'forbidden', 'Only the league admin can give awards');
  const b = await c.req.json<C.CreateAwardRequest>().catch(() => null);
  if (!b?.subjectDid || !b.title) return err(c, 400, 'invalid_request', 'subjectDid and title are required');
  if (!l.members.includes(b.subjectDid)) return err(c, 400, 'invalid_request', 'subjectDid must be a league member');
  const a: D.MockAward = { id: D.nextAwardId(), leagueId: l.id, subject: b.subjectDid, title: b.title, description: b.description, awardedAt: Date.now() };
  D.awards.push(a);
  return c.json<C.CreateAwardResponse>(toAward(a), 201);
});

app.get('/profiles/:did', (c) => {
  const did = c.req.param('did');
  if (!D.people[did]) return err(c, 404, 'not_found', 'No such person');
  const leagues = D.leagues
    .filter((l) => l.members.includes(did))
    .map((l) => {
      const finished = isFinished(l);
      const cur = D.currentRoundN(l);
      return {
        id: l.id,
        name: l.name,
        icon: l.icon,
        status: finished ? ('finished' as const) : ('active' as const),
        round: finished ? undefined : { n: cur, of: D.roundCountFor[l.duration] },
        finalRank: finished ? standings(l).rows.find((x) => x.actor.did === did)?.rank : undefined,
      };
    });
  return c.json<C.ProfileResponse>({
    actor: person(did),
    leagues,
    awards: D.awards.filter((a) => a.subject === did).map(toAward),
  });
});

// ---------- sample images ----------

const tints = ['#BFD0FA', '#F2B8A0', '#B9E0C8', '#F4C542'];
app.get('/mock-images/:n{[0-9]+\\.svg}', (c) => {
  const n = parseInt(c.req.param('n'), 10) % tints.length;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450" viewBox="0 0 600 450"><rect width="600" height="450" fill="${tints[n]}"/><path d="M0 360l160-140 120 100 90-70 230 170v30H0z" fill="#16181D" opacity=".18"/><circle cx="460" cy="120" r="48" fill="#fff" opacity=".7"/></svg>`;
  return c.body(svg, 200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' });
});

app.notFound((c) => err(c, 404, 'not_found', `No route for ${c.req.method} ${new URL(c.req.url).pathname}`));

export default app;
