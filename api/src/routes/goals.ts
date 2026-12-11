import { readWeeklyProgress } from '../weekly-progress';
import { TID } from '@atproto/common-web';
import { isValidUri } from '@atproto/syntax';
import goalSchema from '../../lexicons/com/resolutionleague/goal.json';
import checkinSchema from '../../lexicons/com/resolutionleague/checkin.json';
import type { Context } from 'hono';
import type { AppDeps, AppEnv } from '../app';
import type * as C from '../contract';
import * as D from '../db';
import * as S from '../records';
import { withMutationLock } from '../db/mutations';
import { actor, choice, fail, fitsRecordText, recordText, iso, memberLeague, object, optionalText, personalSpace, reader, recordTarget, roundNumber, routeApp, text, visibleGoal } from './common';

const periods = ['weekly', 'monthly', 'quarterly', 'annual'] as const;
const moods = ['onTrack', 'mixed', 'offTrack'] as const;
const goalFields = goalSchema.defs.main.record.properties;
const checkinFields = checkinSchema.defs.main.record.properties;
const cleanGoal = ({ ownerDid: _owner, ...g }: C.Goal & { ownerDid?: string }): C.Goal => g;
function range(period: C.Period, now: number) {
  const d = new Date(now), year = d.getUTCFullYear(), month = d.getUTCMonth();
  let start: number, end: number;
  if (period === 'annual') { start = Date.UTC(year, 0, 1); end = Date.UTC(year + 1, 0, 1); }
  else if (period === 'quarterly') { const m = Math.floor(month / 3) * 3; start = Date.UTC(year, m, 1); end = Date.UTC(year, m + 3, 1); }
  else if (period === 'monthly') { start = Date.UTC(year, month, 1); end = Date.UTC(year, month + 1, 1); }
  else { start = Date.UTC(year, month, d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * 86400_000; end = start + 7 * 86400_000; }
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}
export function goalsRoutes(deps: AppDeps) {
  const app = routeApp();
  app.get('/me/goals', async c => {
    const did = c.get('did'), period = choice(c.req.query('period') ?? 'weekly', periods, 'period');
    const goals = await D.listOwnerGoals(deps.db, did, { period, currentOnly: true });
    const leagues = new Map((await D.listLeaguesForMember(deps.db, did)).map(l => [l.id, l]));
    const items: C.GoalsViewItem[] = [];
    for (const goal of goals) {
      if (!goal.league) continue;
      const l = leagues.get(goal.league.id);
      if (!l) continue;
      const rounds = await D.listRoundInfos(deps.db, l, deps.now());
      const round = rounds.filter(r => r.status !== 'upcoming').at(-1) ?? rounds[0];
      const checkedIn = (await D.checkedInRounds(deps.db, l.id, did)).includes(round.n);
      items.push({ goal, league: { ...D.toLeagueRef(l), round: { n: round.n, of: round.of } }, checkedIn,
        ...(period === 'weekly' && round.status === 'checkin' && !checkedIn ? { cta: { type: 'weeklyCheckin' as const, leagueId: l.id, round: round.n, dueAt: round.checkinDueAt } } : {}) });
    }
    return c.json<C.GoalsViewResponse>({ period, range: range(period, deps.now()), goals: items, private: goals.filter(g => g.private) });
  });
  app.post('/me/goals', async c => {
    const b = object(await c.req.json().catch(() => null)), did = c.get('did');
    const period = choice(b.period, periods, 'period'), goalText = recordText(b.text, 'text', goalFields.text);
    const category = b.category === undefined ? undefined : recordText(b.category, 'category', goalFields.category);
    if (typeof b.private !== 'boolean') fail(400, 'invalid_request', 'private must be a boolean.');
    const isPrivate = b.private;
    const leagueId = optionalText(b.leagueId, 'leagueId', 100);
    if (b.private === !!leagueId) fail(400, 'invalid_request', 'Private goals must omit leagueId; shared goals require it.');
    const l = leagueId ? await memberLeague(deps, leagueId, did) : undefined;
    const parentId = optionalText(b.parentId, 'parentId', 100), parent = parentId ? await visibleGoal(deps, parentId, did) : undefined;
    if (parent && (parent.ownerDid !== did || parent.league?.id !== leagueId || periods.indexOf(parent.period) !== periods.indexOf(period) + 1)) fail(400, 'invalid_request', 'Parent must be your goal in the same context, one period above this goal.');
    const space = l?.uri ?? personalSpace(did);
    if (l && !fitsRecordText(space, goalFields.league)) fail(409, 'conflict', 'The league Space reference exceeds the goal record limit.');
    if (!l) await deps.spaces.ensure(did);
    return withMutationLock(deps.db, JSON.stringify(['goal', did, leagueId ?? null, period]), deps.now(), async () => {
      const pds = await deps.atproto.restore(did), previous = await D.getCurrentGoal(deps.db, did, leagueId, period);
      const id = D.randomCode(20), rkey = TID.nextStr(), at = iso(deps);
      const record = S.goalToRecord({ period, text: goalText, category, leagueId, parentId, private: isPrivate }, { space, supersedes: previous?.uri, parent: parent?.uri, startsAt: at }, new Date(at));
      const writes: S.Write[] = [];
      let old: S.GoalRecord | undefined;
      if (previous?.uri) {
        const t = recordTarget(previous.uri);
        old = S.parseGoal((await (await reader(deps, did)).readSpaceRecord(t.space, did, t.collection, t.rkey)).value);
        if (!old) throw new Error('Invalid current goal record');
        writes.push({ op: 'update', collection: S.COLLECTIONS.goal, rkey: t.rkey, value: S.endGoal(old, new Date(at)) });
      }
      writes.push({ op: 'create', collection: S.COLLECTIONS.goal, rkey, value: record });
      try {
        await S.applyWrites(pds, { space, repo: did, writes });
        return c.json<C.CreateGoalResponse>(cleanGoal(await D.setGoal(deps.db, { id, uri: S.recordUri(space, did, S.COLLECTIONS.goal, rkey), ownerDid: did, leagueId, period, text: goalText, category, parentId, startsAt: at })), 201);
      } catch (e) {
        if (e instanceof S.RecordAlreadyExistsError) throw e;
        // A committed batch may lose its response. Do not undo a record that D1 references.
        let indexed: Awaited<ReturnType<typeof D.getGoal>> | undefined;
        try { indexed = await D.getGoal(deps.db, id); } catch (err) { console.error('goal compensation could not verify index', err); }
        if (indexed) return c.json<C.CreateGoalResponse>(cleanGoal(indexed), 201);
        if (indexed === undefined) throw e;
        await S.applyWrites(pds, { space, repo: did, writes: [{ op: 'delete', collection: S.COLLECTIONS.goal, rkey }, ...(old && previous?.uri ? [{ op: 'update' as const, collection: S.COLLECTIONS.goal, rkey: S.rkeyOf(previous.uri), value: old }] : [])] }).catch(err => console.error('goal compensation failed', err));
        throw e;
      }
    });
  });
  app.get('/goals/:id', async c => {
    const did = c.get('did'), goal = await visibleGoal(deps, c.req.param('id'), did);
    return c.json<C.GoalDetailResponse>({ goal: cleanGoal(goal), history: await D.goalHistory(deps.db, goal.id), checkins: await D.listGoalCheckins(deps.db, goal.id, did) });
  });
  async function submit(c: Context<AppEnv>, leagueId?: string, n?: number) {
    const did = c.get('did'), type = c.req.header('content-type') ?? '';
    let b: Record<string, unknown>;
    const images: File[] = [];
    if (type.includes('multipart/form-data')) {
      const form = await c.req.raw.formData().catch(() => fail(400, 'invalid_request', 'Invalid multipart body.'));
      const single = (name: string) => { const entries = form.getAll(name); if (entries.length > 1 || entries.some(x => typeof x !== 'string')) fail(400, 'invalid_request', `Invalid ${name}.`); return entries[0]; };
      b = { goalId: single('goalId'), mood: single('mood'), text: single('text'), period: single('period'), links: form.getAll('links'), progress: single('progress') };
      for (const value of form.getAll('images')) { if (typeof value === 'string') fail(400, 'invalid_request', 'images must be files.'); images.push(value as File); }
    } else if (type.includes('application/json')) {
      b = object(await c.req.json().catch(() => null));
      if (b.images !== undefined && (!Array.isArray(b.images) || b.images.length)) fail(400, 'invalid_request', 'Upload images as multipart files.');
    } else fail(400, 'invalid_request', 'Use JSON or multipart/form-data.');
    const goalId = text(b.goalId, 'goalId', 100);
    const content = typeof b.text === 'string' ? b.text.trim() : fail(400, 'invalid_request', 'Invalid text.');
    if (!fitsRecordText(content, checkinFields.text)) fail(400, 'invalid_request', 'Check-in text exceeds the length limit.');
    const mood = b.mood === undefined ? undefined : choice(b.mood, moods, 'mood');
    const period = leagueId ? 'weekly' : choice(b.period, ['weekly', 'monthly', 'quarterly'] as const, 'period');
    if (leagueId && !mood) fail(400, 'invalid_request', 'mood is required.');
    const links = b.links ?? [];
    if (!Array.isArray(links) || links.length > checkinFields.links.maxLength || links.some(link => { if (typeof link !== 'string' || link.length > 2048 || !isValidUri(link)) return true; try { return !['http:', 'https:'].includes(new URL(link).protocol); } catch { return true; } })) fail(400, 'invalid_request', 'links must be up to ten http or https URLs.');
    if (images.length > checkinFields.images.maxLength || images.some(file => !['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(file.type) || file.size <= 0 || file.size > checkinFields.images.items.maxSize)) fail(400, 'invalid_request', 'Upload up to four images of at most 5 MB each (JPEG, PNG, WebP or HEIC).');
    const progress = readWeeklyProgress(b.progress);
    if (b.progress !== undefined && (period !== 'weekly' || !progress)) fail(400, 'invalid_request', 'Invalid weekly progress.');
    if (!content && !images.length && !links.length && !progress) fail(400, 'invalid_request', 'Add weekly progress, text, a link, or a photo.');
    const goal = await visibleGoal(deps, goalId, did);
    if (goal.ownerDid !== did || goal.period !== period || !goal.isCurrent || goal.league?.id !== leagueId) fail(400, 'invalid_request', 'Choose your current goal for this check-in.');
    if (!fitsRecordText(goal.text, checkinSchema.defs.goalRef.properties.text)) fail(409, 'conflict', 'Shorten your current goal before checking in.');
    let space = personalSpace(did);
    if (leagueId && n) {
      const l = await memberLeague(deps, leagueId, did), round = D.roundInfo(l, n, await D.getSchedule(deps.db, l.id, n), deps.now());
      if (round.status !== 'checkin') fail(409, 'round_closed', 'This round is not accepting check-ins.');
      if ((await D.checkedInRounds(deps.db, leagueId, did)).includes(n)) fail(409, 'conflict', 'Already checked in for this round.');
      if (!fitsRecordText(l.uri, checkinFields.league)) fail(409, 'conflict', 'The league Space reference exceeds the check-in record limit.');
      space = l.uri;
    } else await deps.spaces.ensure(did);
    await actor(deps, did);
    const pds = await deps.atproto.restore(did), uploaded: S.BlobRef[] = [];
    for (const image of images) uploaded.push(await S.uploadBlob(pds, await image.arrayBuffer(), image.type));
    const id = D.randomCode(20), rkey = TID.nextStr(), at = iso(deps);
    const record = S.checkinToRecord({ period, goalId, mood, text: content, links, progress } as C.WeeklyCheckinFields | C.PrivateCheckinFields, { goal: { uri: goal.uri!, text: goal.text }, space, round: n, images: uploaded }, new Date(at));
    let uri = S.recordUri(space, did, S.COLLECTIONS.checkin, rkey);
    try {
      uri = (await S.createRecord(pds, { space, repo: did, collection: S.COLLECTIONS.checkin, rkey, record })).uri;
      await D.putCheckin(deps.db, { id, uri, authorDid: did, period, leagueId, round: n, goalId, mood, text: content, links, progress, images: uploaded.map((_, i) => `${deps.origin}/blobs/${id}/${i}`), createdAt: at }); }
    catch (e) {
      if (e instanceof S.RecordAlreadyExistsError) throw e;
      let indexed: C.Checkin | null | undefined;
      try { indexed = await D.getCheckin(deps.db, id, did); } catch (err) { console.error('checkin compensation could not verify index', err); }
      if (indexed) return c.json<C.Checkin>(indexed, 201);
      if (indexed === null) await S.deleteRecord(pds, { space, repo: did, collection: S.COLLECTIONS.checkin, rkey }).catch(err => console.error('checkin compensation failed', err));
      throw e;
    }
    return c.json<C.Checkin>((await D.getCheckin(deps.db, id, did))!, 201);
  }
  app.post('/me/checkins', c => submit(c));
  app.post('/leagues/:id/rounds/:n/checkin', async c => { const l = await memberLeague(deps, c.req.param('id'), c.get('did')); return submit(c, l.id, roundNumber(l, c.req.param('n'))); });
  app.get('/blobs/:id/:n', async c => {
    const did = c.get('did'), checkin = await D.getCheckin(deps.db, c.req.param('id'), did);
    if (!checkin) fail(404, 'not_found', 'Photo not found.');
    if (checkin.leagueId) await memberLeague(deps, checkin.leagueId, did);
    else if (!checkin.isMine) fail(404, 'not_found', 'Photo not found.');
    const rawN = c.req.param('n'), index = Number(rawN);
    if (!/^(0|[1-9][0-9]*)$/.test(rawN) || !Number.isSafeInteger(index) || index >= checkin.images.length) fail(404, 'not_found', 'Photo not found.');
    const t = recordTarget(checkin.uri), r = await reader(deps, did), rec = S.parseCheckin((await r.readSpaceRecord(t.space, t.repo, t.collection, t.rkey)).value), image = rec?.images?.[index];
    if (!image) fail(404, 'not_found', 'Photo not found.');
    const blob = await r.readSpaceBlob(t.space, t.repo, S.blobCid(image));
    c.header('Cache-Control', 'private, no-store'); c.header('X-Content-Type-Options', 'nosniff');
    return c.body(blob.bytes as unknown as ArrayBuffer, 200, { 'Content-Type': image.mimeType });
  });
  return app;
}
