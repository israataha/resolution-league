import { isValidDid } from '@atproto/syntax';
import leagueSchema from '../../lexicons/com/resolutionleague/leagueInfo.json';
import type { AppDeps } from '../app';
import type * as C from '../contract';
import * as D from '../db';
import * as R from '../rounds';
import * as S from '../records';
import { withMutationLock } from '../db/mutations';
import { action, actor, cachedActors, admin, choice, fail, iso, league, memberLeague, object, recordText, roundNumber, routeApp, text } from './common';

import { themes } from '../theme-goals';

export { themes };
const inviteUrl = (code: string) => `https://resolutionleague.com/i/${encodeURIComponent(code)}`;
async function validInvite(deps: AppDeps, code: string) {
  const found = await D.getInvite(deps.db, code, iso(deps));
  if (!found || found.expired) fail(404, 'not_found', 'Invite not found or expired.');
  if (!await D.getMember(deps.db, found.invite.league_id, found.invite.created_by)) fail(404, 'not_found', 'Invite is no longer available.');
  return found.invite;
}
async function join(deps: AppDeps, l: D.LeagueRow, did: string, invite?: D.InviteRow): Promise<C.JoinResponse> {
  return withMutationLock(deps.db, JSON.stringify(['join', l.id, did]), deps.now(), async () => {
    if (await D.getMember(deps.db, l.id, did)) fail(409, 'conflict', 'Already a member of this league.');
    if (Date.parse(l.ends_at) <= deps.now()) fail(409, 'round_closed', 'This league has finished.');
    const authority = await deps.atproto.restore(l.admin_did);
    const pds = await deps.atproto.restore(did);
    await actor(deps, did);
    const target = { space: l.uri, repo: did, collection: S.COLLECTIONS.membership, rkey: S.SELF_RKEY };
    const membershipUri = S.recordUri(l.uri, did, S.COLLECTIONS.membership, S.SELF_RKEY);
    let grantAttempted = false;
    let recordAttempted = false;
    try {
      // A lost response can still mean the PDS applied the grant, so compensate
      // after any attempted grant if the authoritative member row is absent.
      grantAttempted = true;
      await S.addMember(authority, l.uri, did);
      recordAttempted = true;
      await S.putRecord(pds, { ...target, record: S.membershipToRecord({ role: 'member', invitedBy: invite?.created_by }, new Date(deps.now())) });
      await D.joinLeague(deps.db, { leagueId: l.id, did, membershipUri, inviteCode: invite?.code, now: iso(deps) });
      return { leagueId: l.id, membershipUri };
    } catch (error) {
      // The member row may have committed even if its response was lost. Never
      // revoke an indexed member, and never guess when the database is unavailable.
      let member: D.MemberRow | null | undefined;
      try { member = await D.getMember(deps.db, l.id, did); }
      catch (e) { console.error('join compensation could not verify membership', e); }
      if (grantAttempted && member === null) {
        // Delete our record while write access still exists, then revoke access.
        if (recordAttempted) await S.deleteRecord(pds, target).catch(e => console.error('membership record compensation failed', e));
        await S.removeMember(authority, l.uri, did).catch(e => console.error('member grant compensation failed', e));
      }
      throw error;
    }
  });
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
    const fields = leagueSchema.defs.main.record.properties;
    const request: C.CreateLeagueRequest = {
      name: recordText(b.name, 'name', fields.name), description: b.description === '' ? '' : recordText(b.description, 'description', fields.description), icon: b.icon === undefined ? undefined : recordText(b.icon, 'icon', fields.icon),
      duration: choice(b.duration, ['month', 'quarter', 'annual'] as const, 'duration'), startsAt: new Date(startTime).toISOString(),
      mode: choice(b.mode, ['theme', 'ownGoals'] as const, 'mode'), visibility: choice(b.visibility, ['open', 'inviteOnly'] as const, 'visibility'), themeId: b.themeId === undefined ? undefined : recordText(b.themeId, 'themeId', fields.themeId),
    };
    if (b.groupDid !== undefined) {
      if (typeof b.groupDid !== 'string' || !isValidDid(b.groupDid) || request.visibility !== 'open') {
        fail(400, 'invalid_request', 'Only open leagues can be listed on a group page.');
      }
      const groupDid = b.groupDid;
      let group;
      let memberships;
      try {
        if (!deps.getPublicGroup || !deps.listMemberGroups) throw new Error('Missing group host.');
        [group, memberships] = await Promise.all([deps.getPublicGroup(groupDid), deps.listMemberGroups(did)]);
      } catch {
        return c.json({ error: 'group_directory_unavailable', message: 'Could not verify your group membership. Sign in again and retry.' }, 503);
      }
      if (!group) fail(404, 'not_found', 'Group not found.');
      if (!memberships.some(membership => membership.did === groupDid)) fail(403, 'forbidden', 'Join the group before listing a league there.');
      request.groupDid = groupDid;
    }
    if (startTime + R.roundCountFor[request.duration] * R.WEEK <= deps.now()) fail(400, 'invalid_request', 'The league must not already be finished.');
    const preset = request.mode === 'theme' ? themes.find(t => t.id === request.themeId) : undefined;
    if (request.mode === 'theme' && !preset) fail(400, 'invalid_request', 'themeId must be one of GET /themes.');
    if (request.mode === 'ownGoals' && request.themeId) fail(400, 'invalid_request', 'An own-goals league does not have a themeId.');
    if (!preset && b.sharedGoal !== undefined) fail(400, 'invalid_request', 'Only themed leagues have a shared goal.');
    const theme = preset && { ...preset, sharedGoal: b.sharedGoal === undefined
      ? preset.sharedGoals?.[request.duration] ?? preset.sharedGoal
      : recordText(b.sharedGoal, 'sharedGoal', fields.sharedGoal) };
    const parsed = R.creationSchedules({ startsAt: startTime, duration: request.duration }, b.roundSchedules, deps.now());
    if (!parsed.ok) fail(400, 'invalid_request', parsed.message);
    if (theme) request.sharedGoal = theme.sharedGoal;
    const pds = await deps.atproto.restore(did);
    await actor(deps, did);
    const created = await S.createLeagueSpace(pds, did);
    try {
      await S.addMember(pds, created.space, did);
      await S.applyWrites(pds, { space: created.space, repo: did, writes: [
        { op: 'create', collection: S.COLLECTIONS.league, rkey: S.SELF_RKEY, value: S.leagueToRecord(request, new Date(deps.now())) },
        { op: 'create', collection: S.COLLECTIONS.membership, rkey: S.SELF_RKEY, value: S.membershipToRecord({ role: 'admin' }, new Date(deps.now())) },
      ] });
      await D.insertLeague(deps.db, { id: created.id, uri: created.space, ...request, schedules: parsed.schedules, theme, adminDid: did,
        membershipUri: S.recordUri(created.space, did, S.COLLECTIONS.membership, S.SELF_RKEY), createdAt: iso(deps) });
    } catch (error) {
      let indexed: D.LeagueRow | null | undefined;
      try { indexed = await D.getLeague(deps.db, created.id); }
      catch (e) { console.error('league compensation could not verify index', e); }
      if (indexed === null) await S.deleteSpace(pds, created.space).catch(e => console.error('league Space compensation failed', e));
      throw error;
    }
    // Once indexed, this is a valid league. An invite failure must not delete
    // its Space or authoritative league/member rows; the member can retry invites.
    const invite = await D.createInvite(deps.db, { leagueId: created.id, createdBy: did, now: iso(deps) });
    return c.json<C.CreateLeagueResponse>({ id: created.id, inviteUrl: inviteUrl(invite.code) }, 201);
  });
  // Serialize administration across Worker isolates, including retries after partial deletion.
  app.use('/leagues/:id', async (c, next) => {
    if (c.req.method !== 'PATCH' && c.req.method !== 'DELETE') return next();
    const id = c.req.param('id')!;
    const active = await D.getLeague(deps.db, id);
    if (active) admin(active, c.get('did'));
    else {
      const receipt = await D.first<{ admin_did: string }>(deps.db, 'SELECT admin_did FROM league_deletions WHERE league_id = ?', id);
      if (!receipt || receipt.admin_did !== c.get('did')) fail(404, 'not_found', 'League not found.');
    }
    return withMutationLock(deps.db, JSON.stringify(['league-admin', id]), deps.now(), next);
  });
  app.patch('/leagues/:id', async c => {
    const id = c.req.param('id'), did = c.get('did');
    const active = await league(deps, id);
    admin(active, did);
    if (await D.first(deps.db, 'SELECT 1 FROM league_deletions WHERE league_id = ?', id)) {
      fail(409, 'conflict', 'League deletion is in progress.');
    }
    const fields = object(await c.req.json().catch(() => null));
    const keys = Object.keys(fields);
    if (!keys.length || keys.some(key => key !== 'name' && key !== 'sharedGoal')) fail(400, 'invalid_request', 'Provide a name or shared goal.');
    if (fields.sharedGoal !== undefined && active.mode !== 'theme') fail(400, 'invalid_request', 'Only themed leagues have a shared goal.');
    const limits = leagueSchema.defs.main.record.properties;
    const changes = {
      ...(fields.name !== undefined && { name: recordText(fields.name, 'name', limits.name) }),
      ...(fields.sharedGoal !== undefined && { sharedGoal: recordText(fields.sharedGoal, 'sharedGoal', limits.sharedGoal) }),
    };
    if (active.uri !== S.spaceRef(did, id)) throw new Error('League Space does not match its authority.');
    const pds = await deps.atproto.restore(did);
    const target = { space: active.uri, repo: did, collection: S.COLLECTIONS.league, rkey: S.SELF_RKEY };
    const current = await S.getRecord(pds, target);
    const matches = (value: Record<string, unknown>) => Object.entries(changes).every(([key, v]) => value[key] === v);
    const desired = { ...current.value, ...changes };
    if (!matches(current.value)) {
      // Re-read after an uncertain PDS response. A retry can finish the index write alone.
      try { await S.putRecord(pds, { ...target, record: desired }); }
      catch (error) {
        if (!matches((await S.getRecord(pds, target)).value)) throw error;
      }
    }
    await D.run(deps.db, 'UPDATE leagues SET name = ?, shared_goal = ? WHERE id = ? AND admin_did = ?',
      String(desired.name), typeof desired.sharedGoal === 'string' ? desired.sharedGoal : active.shared_goal, id, did);
    return c.body(null, 204);
  });
  app.delete('/leagues/:id', async c => {
    const id = c.req.param('id'), did = c.get('did');
    const active = await D.getLeague(deps.db, id);
    if (active) {
      admin(active, did);
      if (active.uri !== S.spaceRef(did, id)) throw new Error('League Space does not match its authority.');
      await D.run(deps.db, `INSERT OR IGNORE INTO league_deletions (league_id, admin_did, space_uri)
        SELECT id, admin_did, uri FROM leagues WHERE id = ? AND admin_did = ?`, id, did);
    }
    const deletion = await D.first<{ admin_did: string; space_uri: string; completed: number }>(deps.db,
      'SELECT admin_did, space_uri, completed FROM league_deletions WHERE league_id = ?', id);
    if (!deletion || deletion.admin_did !== did) fail(404, 'not_found', 'League not found.');
    if (!deletion.completed) {
      const pds = await deps.atproto.restore(did);
      try { await S.deleteSpace(pds, deletion.space_uri); }
      catch (error) { if (!(error instanceof S.SpaceNotFoundError)) throw error; }
      await D.finishLeagueDeletion(deps.db, id, did);
    }
    return c.body(null, 204);
  });
  app.get('/leagues/:id', async c => {
    const did = c.get('did'), l = await memberLeague(deps, c.req.param('id'), did);
    const next = await action(deps, l, did), members = await D.listMembers(deps.db, l.id);
    const profiles = await cachedActors(deps, members.map(m => m.did));
    const goals = await D.listLeagueCurrentGoals(deps.db, l.id, 'weekly');
    const submitted = new Set(await D.submittedDids(deps.db, l.id, next.round.n));
    const weeklyGoal = await D.getCurrentGoal(deps.db, did, l.id, 'weekly'), leagueGoal = await D.getCurrentGoal(deps.db, did, l.id, ({ month: 'monthly', quarter: 'quarterly', annual: 'annual' } as const)[l.duration]);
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
