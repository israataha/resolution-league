import type { AppDeps } from '../app';
import type * as C from '../contract';
import * as D from '../db';
import * as R from '../rounds';
import * as S from '../records';
import { action, actor, cachedActors, admin, choice, fail, iso, league, memberLeague, object, optionalText, roundNumber, routeApp, text } from './common';

export const themes: C.Theme[] = [
  { id: 'reading', name: 'Reading', category: 'reading', sharedGoal: 'Read 4 books this quarter' },
  { id: 'fitness', name: 'Fitness', category: 'fitness', sharedGoal: 'Move for 30 minutes every day' },
  { id: 'writing', name: 'Writing', category: 'writing', sharedGoal: 'Write 500 words a day' },
];
const inviteUrl = (code: string) => `https://resolutionleague.com/i/${encodeURIComponent(code)}`;
async function validInvite(deps: AppDeps, code: string) {
  const found = await D.getInvite(deps.db, code, iso(deps));
  if (!found || found.expired) fail(404, 'not_found', 'Invite not found or expired.');
  if (!await D.getMember(deps.db, found.invite.league_id, found.invite.created_by)) fail(404, 'not_found', 'Invite is no longer available.');
  return found.invite;
}
async function join(deps: AppDeps, l: D.LeagueRow, did: string, invite?: D.InviteRow): Promise<C.JoinResponse> {
  if (await D.getMember(deps.db, l.id, did)) fail(409, 'conflict', 'Already a member of this league.');
  if (Date.parse(l.ends_at) <= deps.now()) fail(409, 'round_closed', 'This league has finished.');
  const authority = await deps.atproto.restore(l.admin_did);
  const pds = await deps.atproto.restore(did);
  await actor(deps, did);
  await S.addMember(authority, l.uri, did);
  const membershipUri = S.recordUri(l.uri, did, S.COLLECTIONS.membership, S.SELF_RKEY);
  // A retry after an index failure replaces the same membership record.
  await S.putRecord(pds, { space: l.uri, repo: did, collection: S.COLLECTIONS.membership, rkey: S.SELF_RKEY,
    record: S.membershipToRecord({ role: 'member', invitedBy: invite?.created_by }, new Date(deps.now())) });
  await D.joinLeague(deps.db, { leagueId: l.id, did, membershipUri, inviteCode: invite?.code, now: iso(deps) });
  return { leagueId: l.id, membershipUri };
}
export function leaguesRoutes(deps: AppDeps) {
  const app = routeApp();
  app.get('/themes', c => c.json<C.ListThemesResponse>(themes));
  app.get('/leagues', async c => {
    const did = c.get('did');
    return c.json<C.ListMyLeaguesResponse>(await Promise.all((await D.listLeaguesForMember(deps.db, did)).map(async l => ({ ...D.toLeagueBase(l), ...await action(deps, l, did) }))));
  });
  app.get('/leagues/open', async c => {
    const duration = c.req.query('duration');
    const rows = await D.listOpenLeagues(deps.db, { excludeMemberDid: c.get('did'), q: c.req.query('q'),
      duration: duration === undefined ? undefined : choice(duration, ['month', 'quarter', 'annual'] as const, 'duration'), endsAfter: iso(deps) });
    return c.json<C.ListOpenLeaguesResponse>(rows.map(D.toOpenLeague));
  });
  app.post('/leagues', async c => {
    const b = object(await c.req.json().catch(() => null));
    const did = c.get('did');
    const startsAt = text(b.startsAt, 'startsAt', 64), startTime = Date.parse(startsAt);
    if (!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(startsAt) || !Number.isFinite(startTime)) fail(400, 'invalid_request', 'startsAt must be an ISO timestamp with a timezone.');
    const request: C.CreateLeagueRequest = {
      name: text(b.name, 'name', 120), description: b.description === '' ? '' : text(b.description, 'description'), icon: optionalText(b.icon, 'icon', 200),
      duration: choice(b.duration, ['month', 'quarter', 'annual'] as const, 'duration'), startsAt: new Date(startTime).toISOString(),
      mode: choice(b.mode, ['theme', 'ownGoals'] as const, 'mode'), visibility: choice(b.visibility, ['open', 'inviteOnly'] as const, 'visibility'), themeId: optionalText(b.themeId, 'themeId', 100),
    };
    if (startTime + R.roundCountFor[request.duration] * R.WEEK <= deps.now()) fail(400, 'invalid_request', 'The league must not already be finished.');
    const theme = request.mode === 'theme' ? themes.find(t => t.id === request.themeId) : undefined;
    if (request.mode === 'theme' && !theme) fail(400, 'invalid_request', 'themeId must be one of GET /themes.');
    if (request.mode === 'ownGoals' && request.themeId) fail(400, 'invalid_request', 'An own-goals league does not have a themeId.');
    const pds = await deps.atproto.restore(did);
    await actor(deps, did);
    const created = await S.createLeagueSpace(pds, did);
    await S.addMember(pds, created.space, did);
    await S.applyWrites(pds, { space: created.space, repo: did, writes: [
      { op: 'create', collection: S.COLLECTIONS.league, rkey: S.SELF_RKEY, value: S.leagueToRecord(request, new Date(deps.now())) },
      { op: 'create', collection: S.COLLECTIONS.membership, rkey: S.SELF_RKEY, value: S.membershipToRecord({ role: 'admin' }, new Date(deps.now())) },
    ] });
    await D.insertLeague(deps.db, { id: created.id, uri: created.space, ...request, theme, adminDid: did,
      membershipUri: S.recordUri(created.space, did, S.COLLECTIONS.membership, S.SELF_RKEY), createdAt: iso(deps) });
    const invite = await D.createInvite(deps.db, { leagueId: created.id, createdBy: did, now: iso(deps) });
    return c.json<C.CreateLeagueResponse>({ id: created.id, inviteUrl: inviteUrl(invite.code) }, 201);
  });
  app.get('/leagues/:id', async c => {
    const did = c.get('did'), l = await memberLeague(deps, c.req.param('id'), did);
    const next = await action(deps, l, did), members = await D.listMembers(deps.db, l.id);
    const profiles = await cachedActors(deps, members.map(m => m.did));
    const goals = await D.listLeagueCurrentGoals(deps.db, l.id, 'weekly');
    const submitted = new Set(await D.submittedDids(deps.db, l.id, next.round.n));
    const weeklyGoal = await D.getCurrentGoal(deps.db, did, l.id, 'weekly'), leagueGoal = await D.getCurrentGoal(deps.db, did, l.id, 'annual');
    return c.json<C.LeagueDetail>({ ...D.toLeagueBase(l), uri: l.uri, description: l.description, visibility: l.visibility,
      startsAt: l.starts_at, endsAt: l.ends_at, admin: await actor(deps, l.admin_did), isAdmin: l.admin_did === did,
      round: next.round, me: { cta: next.cta, ...(weeklyGoal ? { weeklyGoal } : {}), ...(leagueGoal ? { leagueGoal } : {}) },
      members: await Promise.all(members.map(async m => {
        const goal = goals.find(g => g.ownerDid === m.did);
        return { actor: profiles.get(m.did)!, joinedAt: m.joinedAt, role: m.did === l.admin_did ? 'admin' as const : 'member' as const,
          submitted: submitted.has(m.did), ...(goal ? { weeklyGoal: { id: goal.id, text: goal.text } } : {}) };
      })), submittedCount: submitted.size,
    });
  });
  app.post('/leagues/:id/join', async c => {
    const l = await league(deps, c.req.param('id'));
    if (l.visibility !== 'open') fail(403, 'forbidden', 'An invite is required to join this league.');
    return c.json<C.JoinResponse>(await join(deps, l, c.get('did')));
  });
  app.post('/leagues/:id/invites', async c => {
    const l = await memberLeague(deps, c.req.param('id'), c.get('did'));
    const invite = await D.createInvite(deps.db, { leagueId: l.id, createdBy: c.get('did'), now: iso(deps) });
    return c.json<C.CreateInviteResponse>({ code: invite.code, url: inviteUrl(invite.code) }, 201);
  });
  app.get('/invites/:code', async c => {
    const invite = await validInvite(deps, c.req.param('code')), l = await league(deps, invite.league_id);
    if (Date.parse(l.ends_at) <= deps.now()) fail(404, 'not_found', 'This league has finished.');
    const members = await D.listMembers(deps.db, l.id);
    return c.json<C.InvitePreview>({ code: invite.code, invitedBy: await actor(deps, invite.created_by), league: {
      ...D.toOpenLeague(l), visibility: l.visibility, roundCount: R.roundCountFor[l.duration], members: await Promise.all(members.slice(0, 5).map(m => actor(deps, m.did))),
    } });
  });
  app.post('/invites/:code/join', async c => {
    const invite = await validInvite(deps, c.req.param('code'));
    return c.json<C.JoinResponse>(await join(deps, await league(deps, invite.league_id), c.get('did'), invite));
  });
  app.put('/leagues/:id/rounds/:n/schedule', async c => {
    const did = c.get('did'), l = await memberLeague(deps, c.req.param('id'), did);
    admin(l, did);
    const n = roundNumber(l, c.req.param('n')), current = await D.getSchedule(deps.db, l.id, n);
    const b = object(await c.req.json().catch(() => null));
    const validated = R.validateSchedule({ startsAt: Date.parse(l.starts_at), duration: l.duration }, n,
      current ? { checkinDueAt: Date.parse(current.checkin_due_at), votingClosesAt: Date.parse(current.voting_closes_at) } : undefined, b, deps.now());
    if (!validated.ok) fail(validated.code === 'invalid_request' ? 400 : 409, validated.code, validated.message);
    const schedule = await D.setSchedule(deps.db, { leagueId: l.id, round: n, checkinDueAt: new Date(validated.checkinDueAt).toISOString(),
      votingClosesAt: new Date(validated.votingClosesAt).toISOString(), setBy: did, now: iso(deps) });
    return c.json<C.SetRoundScheduleResponse>(D.roundInfo(l, n, schedule, deps.now()));
  });
  return app;
}
