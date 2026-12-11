import { isValidTid } from '@atproto/syntax';
import assert from 'node:assert/strict';
import { createTestApp } from '../src/testing/app';
import { fakePds } from '../src/testing/pds';
import * as D from '../src/db';
import * as S from '../src/records';

const pds = fakePds(), t = createTestApp({ atproto: { restore: pds.restore }, spaceReader: pds.spaceReader });
const alice = await t.signIn('did:plc:alice'), bob = await t.signIn('did:plc:bob'), outsider = await t.signIn('did:plc:outsider');
async function json(path: string, headers = alice.headers, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  const r = await t.app.request(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, body: await r.json() as any };
}
const creator = await t.signIn('did:plc:durationadmin'), participant = await t.signIn('did:plc:durationmember');
// A member's league goal follows the league duration. Every shorter goal
// belongs to that same member and links to the immediately longer period.
for (const [duration, periods] of Object.entries({
  month: ['monthly', 'weekly'],
  quarter: ['quarterly', 'monthly', 'weekly'],
  annual: ['annual', 'quarterly', 'monthly', 'weekly'],
})) {
  const created = await json('/leagues', creator.headers, {
    name: `New Year ${duration}`, description: '', duration,
    startsAt: '2027-01-04T00:00:00.000Z', mode: 'ownGoals', visibility: 'inviteOnly',
  });
  assert.equal(created.status, 201);
  const id = created.body.id;
  const invite = new URL(created.body.inviteUrl).pathname.split('/').pop();
  assert.equal((await json(`/invites/${invite}/join`, participant.headers, {})).status, 200);
  for (const member of [creator, participant]) {
    let parentId: string | undefined;
    let rootId: string | undefined;
    for (const period of periods) {
      const goal = await json('/me/goals', member.headers, {
        period, text: `My ${period} reading goal`, private: false, leagueId: id, parentId,
      });
      assert.equal(goal.status, 201);
      assert.equal(goal.body.parent?.id, parentId);
      rootId ??= goal.body.id;
      parentId = goal.body.id;
    }
    const detail = await json(`/leagues/${id}`, member.headers);
    assert.equal(detail.body.me.leagueGoal?.id, rootId, `${duration} league goal should be ${periods[0]}`);
    assert.equal(detail.body.me.weeklyGoal?.id, parentId);
  }
}
const created = await json('/leagues', alice.headers, { name: 'Demo', description: '', duration: 'month', startsAt: '2027-01-04T00:00:00.000Z', mode: 'ownGoals', visibility: 'inviteOnly' });
assert.equal(created.status, 201, JSON.stringify(created.body));
const leagueId = created.body.id;
assert.equal((await json(`/invites/${new URL(created.body.inviteUrl).pathname.split('/').pop()}/join`, bob.headers, {})).status, 200);
assert.equal((await json('/me/goals', alice.headers, { period: 'weekly', text: 'No privacy flag' })).status, 400);
assert.equal((await json('/me/goals', outsider.headers, { period: 'weekly', text: 'No access', private: false, leagueId })).status, 403);
const first = await json('/me/goals', alice.headers, { period: 'weekly', text: 'Walk daily', private: false, leagueId });
assert.equal(first.status, 201, JSON.stringify(first.body));
assert.equal(first.body.ownerDid, undefined);
const goal = await json('/me/goals', alice.headers, { period: 'weekly', text: 'Walk 30 minutes', private: false, leagueId });
assert.equal(goal.status, 201, JSON.stringify(goal.body));
assert.equal(goal.body.supersedes, first.body.id);
const old = await D.getGoal(t.deps.db, first.body.id);
assert.equal(old!.isCurrent, false);
assert.ok(S.parseGoal(pds.records.get(first.body.uri)!.value)?.endsAt, 'old PDS goal is ended too');
const detail = await json(`/goals/${goal.body.id}`);
assert.equal(detail.body.history[0].id, first.body.id);
assert.equal((await json(`/goals/${goal.body.id}`, bob.headers)).status, 200);
assert.equal((await json(`/goals/${goal.body.id}`, outsider.headers)).status, 403);
const privateGoal = await json('/me/goals', alice.headers, { period: 'monthly', text: 'Private review', private: true });
assert.equal(privateGoal.status, 201, JSON.stringify(privateGoal.body));
assert.equal((await json(`/goals/${privateGoal.body.id}`, bob.headers)).status, 404);
assert.equal((await json('/me/goals', alice.headers, { period: 'weekly', text: 'Leaky parent', private: false, leagueId, parentId: privateGoal.body.id })).status, 400);
assert.equal((await json('/me/checkins', alice.headers, { period: 'monthly', goalId: privateGoal.body.id, text: 'Good month' })).status, 201);
assert.equal((await json('/me/checkins', bob.headers, { period: 'monthly', goalId: privateGoal.body.id, text: 'Steal' })).status, 404);
const blog = await json('/me/goals', alice.headers, { period: 'weekly', private: true, text: 'Write a blog post' });
const reflection = { period: 'weekly', goalId: blog.body.id, text: 'Published my post' };
const saved = await json('/me/checkins', alice.headers, reflection);
assert.equal(saved.status, 201, JSON.stringify(saved.body));
assert.equal(pds.records.get(saved.body.uri)!.value.league, undefined);
assert.equal((await json('/me/checkins', bob.headers, reflection)).status, 404);
assert.equal((await json('/me/checkins', alice.headers, { ...reflection, goalId: goal.body.id })).status, 400);
assert.equal((await json('/goals/' + blog.body.id)).body.checkins[0].text, reflection.text);
const once = { mode: 'once', completed: false };
const progressOnly = await json('/me/checkins', alice.headers, { ...reflection, text: '', progress: once });
assert.equal(progressOnly.status, 201);
assert.deepEqual(progressOnly.body.progress, once);
assert.deepEqual(pds.records.get(progressOnly.body.uri)!.value.progress, once);
assert.equal((await json('/me/checkins', bob.headers, { ...reflection, text: '', progress: once })).status, 404);
assert.equal((await json('/me/checkins', alice.headers, {
  ...reflection, progress: { mode: 'days', weekEnding: '2027-02-30', targetDays: 3, completedDays: [0, 2] },
})).status, 400);
// Exercise both byte and grapheme limits, including edits that replace a current goal.
const cluster = 'a' + '\u0301'.repeat(5); // One grapheme, eleven UTF-8 bytes.
const goalInput = { period: 'annual', private: true };
const boundaryGoal = await json('/me/goals', alice.headers, { ...goalInput, text: '😀'.repeat(300), category: 'é'.repeat(32) });
assert.equal(boundaryGoal.status, 201);
for (const fields of [{ text: 'a'.repeat(301) }, { text: cluster.repeat(273) }, { text: 'Valid', category: 'é'.repeat(33) }]) {
  assert.equal((await json('/me/goals', alice.headers, { ...goalInput, ...fields })).status, 400);
}
assert.equal((await D.getGoal(t.deps.db, boundaryGoal.body.id))?.isCurrent, true);
const privateInput = { period: 'monthly', goalId: privateGoal.body.id };
assert.equal((await json('/me/checkins', alice.headers, { ...privateInput, text: '😀'.repeat(1000) })).status, 201);
for (const fields of [{ text: 'a'.repeat(1001) }, { text: cluster.repeat(910) }, { text: '', links: ['https://example.com/a b'] }]) {
  assert.equal((await json('/me/checkins', alice.headers, { ...privateInput, ...fields })).status, 400);
}
// Existing goals may predate validation. Their text is embedded in each new check-in.
await t.deps.db.prepare('UPDATE goals_index SET text = ? WHERE id = ?').bind('a'.repeat(301), privateGoal.body.id).run();
assert.equal((await json('/me/checkins', alice.headers, { ...privateInput, text: 'Review' })).status, 409);
await t.deps.db.prepare('UPDATE goals_index SET text = ? WHERE id = ?').bind(privateGoal.body.text, privateGoal.body.id).run();
for (const size of [5_000_001, 5_000_000]) {
  const upload = new FormData();
  upload.set('goalId', privateGoal.body.id);
  upload.set('period', 'monthly');
  upload.set('text', '');
  upload.set('images', new File([new Uint8Array(size)], 'proof.png', { type: 'image/png' }));
  const result = await t.app.request('/me/checkins', { method: 'POST', headers: { authorization: alice.headers.authorization }, body: upload });
  assert.equal(result.status, size === 5_000_000 ? 201 : 400);
}
const form = new FormData();
const daily = { mode: 'days', weekEnding: '2027-01-10', targetDays: 3, completedDays: [1, 3, 5] };
form.set('progress', JSON.stringify(daily));
form.set('goalId', goal.body.id); form.set('mood', 'onTrack'); form.set('text', 'Done!'); form.append('links', 'https://example.com/proof');
form.append('images', new File([new Uint8Array([137,80,78,71])], 'proof.png', { type: 'image/png' }));
const response = await t.app.request(`/leagues/${leagueId}/rounds/1/checkin`, { method: 'POST', headers: { authorization: alice.headers.authorization }, body: form });
const checkin = await response.json() as any;
assert.equal(response.status, 201, JSON.stringify(checkin));
assert.deepEqual(checkin.progress, daily);
assert.deepEqual(pds.records.get(checkin.uri)!.value.progress, daily);
assert.deepEqual((await json('/goals/' + goal.body.id)).body.checkins[0].progress, daily);
assert.deepEqual(checkin.images, [`${t.deps.origin}/blobs/${checkin.id}/0`]);
assert.equal((await json(`/leagues/${leagueId}/rounds/1/checkin`, alice.headers, { goalId: goal.body.id, mood: 'onTrack', text: 'Again' })).status, 409);
const photoPath = `/blobs/${checkin.id}/0`;
assert.equal((await t.app.request(photoPath)).status, 401);
assert.equal((await t.app.request(photoPath, { headers: outsider.headers })).status, 403);
const photo = await t.app.request(photoPath, { headers: bob.headers });
assert.equal(photo.status, 200);
assert.equal(photo.headers.get('cache-control'), 'private, no-store');
assert.equal(photo.headers.get('content-type'), 'image/png');
assert.deepEqual([...new Uint8Array(await photo.arrayBuffer())], [137,80,78,71]);
assert.equal((await t.app.request(`/blobs/${checkin.id}/1`, { headers: alice.headers })).status, 404);
assert.equal((await t.app.request(`/blobs/${checkin.id}/-1`, { headers: alice.headers })).status, 404);
const view = await json('/me/goals');
assert.equal(view.body.goals.length, 1);
assert.equal(view.body.goals[0].checkedIn, true);
const bobGoal = await json('/me/goals', bob.headers, { period: 'weekly', text: 'Read', private: false, leagueId });
t.clock.now = Date.parse('2027-01-11T00:00:00.000Z');
assert.equal((await json(`/leagues/${leagueId}/rounds/1/checkin`, bob.headers, { goalId: bobGoal.body.id, mood: 'mixed', text: 'Too late' })).status, 409);
// Hold a PDS write open and send an overlapping replacement through the actual router.
const originalRestore = t.deps.atproto.restore;
let entered!: () => void, release!: () => void;
const started = new Promise<void>(r => { entered = r; });
const held = new Promise<void>(r => { release = r; });
let block = true;
t.deps.atproto.restore = async did => {
  const connection = await originalRestore(did);
  return { fetch: async (path, init) => {
    if (did === 'did:plc:bob' && path.endsWith('.applyWrites') && block) { block = false; entered(); await held; }
    return connection.fetch(path, init);
  } };
};
const replacement = json('/me/goals', bob.headers, { period: 'weekly', text: 'Winner', private: false, leagueId });
await started;
const overlap = await json('/me/goals', bob.headers, { period: 'weekly', text: 'Overlap', private: false, leagueId });
assert.equal(overlap.status, 409, 'overlapping PDS/D1 goal writes cannot both proceed');
release();
const winner = await replacement;
assert.equal(winner.status, 201);
assert.equal(winner.body.supersedes, bobGoal.body.id);
assert.ok(S.parseGoal(pds.records.get(bobGoal.body.uri)!.value)?.endsAt);
assert.equal((await D.getCurrentGoal(t.deps.db, 'did:plc:bob', leagueId, 'weekly'))?.id, winner.body.id);
t.deps.atproto.restore = originalRestore;
// A database operation may commit before its acknowledgement is lost.
const baseDb = t.deps.db;
let loseBatch = true;
t.deps.db = { prepare: sql => baseDb.prepare(sql), batch: async statements => {
  const result = await baseDb.batch(statements);
  if (loseBatch) { loseBatch = false; throw new Error('simulated lost batch acknowledgement'); }
  return result;
} };
const recoveredGoal = await json('/me/goals', alice.headers, { period: 'monthly', text: 'Persist despite lost acknowledgement', private: true });
assert.equal(recoveredGoal.status, 201);
assert.ok(pds.records.has(recoveredGoal.body.uri), 'committed goal must retain its PDS record');
assert.equal((await D.getGoal(baseDb, recoveredGoal.body.id))?.isCurrent, true);
t.deps.db = { batch: statements => baseDb.batch(statements), prepare: sql => {
  let statement = baseDb.prepare(sql);
  if (!sql.includes('INSERT INTO checkins_index')) return statement;
  const wrapped: D.DbStatement = {
    bind: (...values) => { statement = statement.bind(...values); return wrapped; },
    all: () => statement.all(), first: () => statement.first(),
    run: async () => { await statement.run(); throw new Error('simulated lost check-in acknowledgement'); },
  };
  return wrapped;
} };
const recoveredCheckin = await json('/me/checkins', alice.headers, { period: 'monthly', goalId: recoveredGoal.body.id, text: 'Record stays consistent' });
assert.equal(recoveredCheckin.status, 201);
assert.ok(pds.records.has(recoveredCheckin.body.uri), 'committed check-in must retain its PDS record');
t.deps.db = baseDb;
// A lost PDS acknowledgement must not leave orphaned goal/check-in records.
const recordsBefore = pds.records.size;
let failMethod = '.applyWrites';
t.deps.atproto.restore = async did => {
  const connection = await originalRestore(did);
  return { fetch: async (path, init) => {
    const response = await connection.fetch(path, init);
    if (path.endsWith(failMethod)) { failMethod = 'never'; throw new Error('simulated lost PDS acknowledgement'); }
    return response;
  } };
};
const lostGoal = await json('/me/goals', alice.headers, { period: 'monthly', text: 'Lost PDS response', private: true });
assert.equal(lostGoal.status, 500);
assert.equal(pds.records.size, recordsBefore, 'failed PDS goal response is compensated');
assert.equal(S.parseGoal(pds.records.get(recoveredGoal.body.uri)!.value)?.endsAt, undefined);
assert.equal((await D.getCurrentGoal(baseDb, 'did:plc:alice', undefined, 'monthly'))?.id, recoveredGoal.body.id);
failMethod = '.createRecord';
const lostCheckin = await json('/me/checkins', alice.headers, { period: 'monthly', goalId: recoveredGoal.body.id, text: 'Lost PDS check-in response' });
assert.equal(lostCheckin.status, 500);
assert.equal(pds.records.size, recordsBefore, 'failed PDS check-in response is compensated');
t.deps.atproto.restore = originalRestore;
// No sample-user state may leak through the real app.
assert.deepEqual((await json('/leagues', outsider.headers)).body, []);
assert.equal((await json('/mock-images/anything', outsider.headers)).status, 404);
assert.equal((await t.app.request('/me/checkins', { method: 'POST', headers: { ...alice.headers, 'content-length': String(23 * 1024 * 1024) }, body: '{}' })).status, 413, 'oversized upload refused before parsing');
for (const record of pds.records.values()) {
  if ([S.COLLECTIONS.goal, S.COLLECTIONS.checkin].includes(record.value.$type)) assert.ok(isValidTid(S.rkeyOf(record.uri)), 'PDS keys match the declared TID schema while API IDs remain opaque');
}
console.log('goals, check-ins, and authenticated photos OK');
