// Tests the app database layer: the real migrations and repository code over node:sqlite.
// Run: npm run test:db
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as db from '../src/db';
import { nodeDb } from '../src/db/node-sqlite';

const migrationsDir = join(import.meta.dirname, '../migrations');

function freshDb() {
  const d = nodeDb();
  for (const f of readdirSync(migrationsDir).filter((n) => n.endsWith('.sql')).sort()) d.raw.exec(readFileSync(join(migrationsDir, f), 'utf8'));
  return d;
}

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CARA = 'did:plc:cara';
const DAY = 24 * 60 * 60 * 1000;
const MONDAY = '2027-01-04T00:00:00.000Z';

async function seedLeague(d: db.Db, id: string, o: Partial<db.NewLeague> = {}) {
  await db.insertLeague(d, {
    id, uri: `at:space/${ALICE}/com.resolutionleague.league/${id}`, name: id, duration: 'quarter', mode: 'ownGoals',
    visibility: 'open', startsAt: MONDAY, adminDid: ALICE, membershipUri: `at://${ALICE}/com.resolutionleague.membership/${id}`,
    createdAt: '2026-12-01T00:00:00.000Z', ...o,
  });
}

const tests: [string, () => Promise<void>][] = [];
const test = (name: string, fn: () => Promise<void>) => tests.push([name, fn]);
const rejects = (p: Promise<unknown>, type: new (...a: never[]) => Error) => assert.rejects(p, (e) => e instanceof type);

test('migrations apply in order and create the tables', async () => {
  const d = freshDb();
  const names = (await db.all<{ name: string }>(d, `SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)).map((r) => r.name);
  for (const t of ['actors', 'awards_index', 'ballots', 'checkins_index', 'goals_index', 'invites', 'league_members', 'leagues', 'round_schedules']) assert.ok(names.includes(t), t);
});

test('insertLeague makes the admin the first member; duplicate id conflicts', async () => {
  const d = freshDb();
  await seedLeague(d, 'reading', { mode: 'theme', theme: { id: 'reading', name: 'Reading', category: 'reading', sharedGoal: 'Read 4 books' }, icon: 'book' });
  const l = (await db.getLeague(d, 'reading'))!;
  assert.equal(l.member_count, 1);
  assert.equal(l.ends_at, new Date(Date.parse(MONDAY) + 13 * 7 * DAY).toISOString());
  assert.deepEqual(db.toOpenLeague(l).theme, { id: 'reading', name: 'Reading', category: 'reading', sharedGoal: 'Read 4 books' });
  assert.deepEqual((await db.listMembers(d, 'reading')).map((m) => m.did), [ALICE]);
  await rejects(seedLeague(d, 'reading'), db.DbConflictError);
  assert.equal((await db.getLeague(d, 'reading'))!.member_count, 1);
});

test('theme leagues require a theme', async () => {
  const d = freshDb();
  await assert.rejects(seedLeague(d, 'x', { mode: 'theme' }));
  assert.equal(await db.getLeague(d, 'x'), null); // batch rolled back
});

test('join: member row and count are atomic; duplicate member conflicts and changes nothing', async () => {
  const d = freshDb();
  await seedLeague(d, 'l1');
  await db.joinLeague(d, { leagueId: 'l1', did: BOB, membershipUri: 'at://bob/m/1' });
  assert.equal((await db.getLeague(d, 'l1'))!.member_count, 2);
  await rejects(db.joinLeague(d, { leagueId: 'l1', did: BOB, membershipUri: 'at://bob/m/2' }), db.DbConflictError);
  assert.equal((await db.getLeague(d, 'l1'))!.member_count, 2);
  assert.equal((await db.getMember(d, 'l1', BOB))!.membership_uri, 'at://bob/m/1');
  await rejects(db.joinLeague(d, { leagueId: 'nope', did: BOB, membershipUri: 'x' }), db.DbNotFoundError);
  assert.deepEqual((await db.listLeaguesForMember(d, BOB)).map((l) => l.id), ['l1']);
});

test('members come with cached actor profiles, falling back to the DID', async () => {
  const d = freshDb();
  await seedLeague(d, 'l1');
  await db.joinLeague(d, { leagueId: 'l1', did: BOB, membershipUri: 'x', now: '2026-12-02T00:00:00.000Z' });
  await db.upsertActor(d, { did: BOB, handle: 'bob.test', displayName: 'Bob', pronouns: 'he/him' });
  const [alice, bob] = await db.listMembers(d, 'l1');
  assert.deepEqual(alice.actor, { did: ALICE, handle: ALICE });
  assert.deepEqual(bob.actor, { did: BOB, handle: 'bob.test', displayName: 'Bob', pronouns: 'he/him' });
});

test('open-league search: q, duration, exclusion of mine and of invite-only', async () => {
  const d = freshDb();
  await seedLeague(d, 'read', { name: 'Reading League', duration: 'quarter' });
  await seedLeague(d, 'run', { name: 'Run 100%_Club', duration: 'month', description: 'miles' });
  await seedLeague(d, 'move', { name: 'Move', duration: 'month', mode: 'theme', theme: { id: 'fit', name: 'Fitness', category: 'fitness', sharedGoal: 'g' } });
  await seedLeague(d, 'secret', { name: 'Reading Secret', visibility: 'inviteOnly' });
  await seedLeague(d, 'old', { name: 'Old reading', startsAt: '2020-01-06T00:00:00.000Z' });
  const ids = async (o: db.OpenLeagueQuery) => (await db.listOpenLeagues(d, o)).map((l) => l.id);
  assert.deepEqual(await ids({ endsAfter: '2026-01-01T00:00:00.000Z' }), ['move', 'read', 'run']);
  assert.deepEqual(await ids({ q: 'READ', endsAfter: '2026-01-01T00:00:00.000Z' }), ['read']);
  assert.deepEqual(await ids({ duration: 'month', endsAfter: '2026-01-01T00:00:00.000Z' }), ['move', 'run']);
  assert.deepEqual(await ids({ q: 'fitness' }), ['move']); // theme name
  assert.deepEqual(await ids({ q: '100%_' }), ['run']); // LIKE wildcards are escaped
  assert.deepEqual(await ids({ q: '%' }), ['run']);
  assert.deepEqual(await ids({ q: "x' OR 1=1 --" }), []);
  assert.deepEqual(await ids({ q: 'read', excludeMemberDid: ALICE }), []); // alice admins them all
  assert.deepEqual(await ids({ q: 'miles', excludeMemberDid: BOB }), ['run']);
});

test('invite lifecycle: create, preview, join, expiry, wrong league, duplicate', async () => {
  const d = freshDb();
  await seedLeague(d, 'a', { visibility: 'inviteOnly' });
  await seedLeague(d, 'b');
  const inv = await db.createInvite(d, { leagueId: 'a', createdBy: ALICE, now: '2026-12-01T00:00:00.000Z' });
  assert.match(inv.code, /^[a-z2-9]{8}$/);
  assert.equal((await db.getInvite(d, inv.code, '2026-12-02T00:00:00.000Z'))!.expired, false);
  assert.equal(await db.getInvite(d, 'unknown'), null);

  await db.joinLeague(d, { leagueId: 'a', did: BOB, membershipUri: 'x', inviteCode: inv.code });
  assert.equal((await db.getInvite(d, inv.code))!.invite.use_count, 1);
  assert.equal((await db.getMember(d, 'a', BOB))!.invite_code, inv.code);
  await rejects(db.joinLeague(d, { leagueId: 'a', did: BOB, membershipUri: 'y', inviteCode: inv.code }), db.DbConflictError);
  assert.equal((await db.getInvite(d, inv.code))!.invite.use_count, 1); // rolled back
  await rejects(db.joinLeague(d, { leagueId: 'b', did: CARA, membershipUri: 'x', inviteCode: inv.code }), db.DbNotFoundError);

  const soon = await db.createInvite(d, { leagueId: 'a', createdBy: ALICE, code: 'soon', expiresAt: '2026-12-10T00:00:00.000Z' });
  assert.equal((await db.getInvite(d, soon.code, '2026-12-09T00:00:00.000Z'))!.expired, false);
  assert.equal((await db.getInvite(d, soon.code, '2026-12-10T00:00:00.000Z'))!.expired, true);
  await rejects(db.joinLeague(d, { leagueId: 'a', did: CARA, membershipUri: 'x', inviteCode: 'soon', now: '2026-12-11T00:00:00.000Z' }), db.DbNotFoundError);
  assert.equal(await db.getMember(d, 'a', CARA), null);
  await rejects(db.createInvite(d, { leagueId: 'a', createdBy: ALICE, code: 'soon' }), db.DbConflictError);
  await rejects(db.createInvite(d, { leagueId: 'missing', createdBy: ALICE }), db.DbNotFoundError);
  assert.equal((await db.listInvites(d, 'a')).length, 2);
});

test('round schedule: defaults, upsert, validation', async () => {
  const d = freshDb();
  await seedLeague(d, 'l1', { duration: 'month' });
  const l = (await db.getLeague(d, 'l1'))!;
  const now = Date.parse(MONDAY) + 1 * DAY; // Tuesday of round 1
  let r2 = db.roundInfo(l, 2, await db.getSchedule(d, 'l1', 2), now);
  assert.equal(r2.customSchedule, false);
  assert.equal(r2.status, 'upcoming');
  assert.equal(r2.checkinDueAt, '2027-01-17T21:00:00.000Z'); // Sunday 21:00 of week 2
  assert.equal(r2.votingClosesAt, '2027-01-20T21:00:00.000Z'); // following Wednesday 21:00
  assert.equal(r2.votingOpensAt, r2.checkinDueAt);
  assert.equal(r2.of, 4);

  const due = '2027-01-15T18:00:00.000Z';
  const close = '2027-01-18T18:00:00.000Z';
  assert.equal(db.validateSchedule(r2, { checkinDueAt: due, votingClosesAt: close }, now), null);
  await db.setSchedule(d, { leagueId: 'l1', round: 2, checkinDueAt: due, votingClosesAt: close, setBy: ALICE, now: '2027-01-01T00:00:00.000Z' });
  const later = '2027-01-19T18:00:00.000Z';
  await db.setSchedule(d, { leagueId: 'l1', round: 2, checkinDueAt: due, votingClosesAt: later, setBy: ALICE, now: '2027-01-02T00:00:00.000Z' });
  assert.equal((await db.listSchedules(d, 'l1')).length, 1); // upsert, not insert
  const row = (await db.getSchedule(d, 'l1', 2))!;
  assert.equal(row.voting_closes_at, later);
  assert.equal(row.updated_at, '2027-01-02T00:00:00.000Z');
  r2 = db.roundInfo(l, 2, row, now);
  assert.deepEqual([r2.customSchedule, r2.checkinDueAt, r2.votingClosesAt], [true, due, later]);

  const rounds = await db.listRoundInfos(d, l, now);
  assert.deepEqual(rounds.map((r) => r.status), ['checkin', 'upcoming', 'upcoming', 'upcoming']);
  assert.equal(rounds[1].customSchedule, true);

  // the schedule table itself refuses a window that ends before it opens
  await assert.rejects(db.setSchedule(d, { leagueId: 'l1', round: 3, checkinDueAt: close, votingClosesAt: due, setBy: ALICE }));
  await rejects(db.setSchedule(d, { leagueId: 'nope', round: 1, checkinDueAt: due, votingClosesAt: close, setBy: ALICE }).catch((e) => db.mapDbError(e, 'c', 'nf')), db.DbNotFoundError);

  // validateSchedule rules
  const bad = (req: { checkinDueAt: string; votingClosesAt: string }, info = r2, t = now) => db.validateSchedule(info, req, t)?.error;
  assert.equal(bad({ checkinDueAt: '2027-01-10T00:00:00.000Z', votingClosesAt: close }), 'invalid_request'); // before the round starts
  assert.equal(bad({ checkinDueAt: '2027-01-21T00:00:00.000Z', votingClosesAt: '2027-01-22T00:00:00.000Z' }), 'invalid_request'); // after startsAt + 7d
  assert.equal(bad({ checkinDueAt: due, votingClosesAt: '2027-01-26T00:00:00.000Z' }), 'invalid_request'); // > due + 7d
  assert.equal(bad({ checkinDueAt: due, votingClosesAt: due }), 'invalid_request');
  assert.equal(bad({ checkinDueAt: 'nope', votingClosesAt: close }), 'invalid_request');
  const voting = Date.parse(r2.checkinDueAt) + DAY;
  assert.equal(bad({ checkinDueAt: '2027-01-16T00:00:00.000Z', votingClosesAt: close }, r2, voting), 'invalid_request'); // due frozen
  assert.equal(bad({ checkinDueAt: r2.checkinDueAt, votingClosesAt: '2027-01-19T21:00:00.000Z' }, r2, voting), undefined); // can still move close
  assert.equal(bad({ checkinDueAt: r2.checkinDueAt, votingClosesAt: '2027-01-16T00:00:00.000Z' }, r2, voting), 'invalid_request'); // must stay in the future
  assert.equal(bad({ checkinDueAt: due, votingClosesAt: close }, r2, Date.parse(r2.votingClosesAt) + DAY), 'round_closed');
});

test('ballots: one per voter per round, count, mine, all', async () => {
  const d = freshDb();
  await seedLeague(d, 'l1');
  const b = { first: 'c1', second: 'c2', third: 'c3' };
  await db.castBallot(d, { leagueId: 'l1', round: 1, voterDid: ALICE, ballot: b });
  await rejects(db.castBallot(d, { leagueId: 'l1', round: 1, voterDid: ALICE, ballot: { first: 'c3', second: 'c2', third: 'c1' } }), db.DbConflictError);
  assert.deepEqual(await db.getMyBallot(d, 'l1', 1, ALICE), b); // the first vote stands
  await db.castBallot(d, { leagueId: 'l1', round: 1, voterDid: BOB, ballot: { first: 'c1', second: 'c3', third: 'c2' } });
  await db.castBallot(d, { leagueId: 'l1', round: 2, voterDid: ALICE, ballot: b }); // other round is fine
  assert.equal(await db.countBallots(d, 'l1', 1), 2);
  assert.equal(await db.countBallots(d, 'l1', 3), 0);
  assert.equal(await db.getMyBallot(d, 'l1', 1, CARA), null);
  assert.deepEqual((await db.listBallots(d, 'l1', 1)).map((x) => x.voter_did).sort(), [ALICE, BOB]);
  assert.deepEqual(await db.votedRounds(d, 'l1', ALICE), [1, 2]);
  await assert.rejects(db.castBallot(d, { leagueId: 'l1', round: 5, voterDid: ALICE, ballot: { first: 'c1', second: 'c1', third: 'c2' } }), RangeError);
  await rejects(db.castBallot(d, { leagueId: 'nope', round: 1, voterDid: ALICE, ballot: b }), db.DbNotFoundError);
});

test('concurrent double vote: exactly one wins', async () => {
  const d = freshDb();
  await seedLeague(d, 'l1');
  const attempt = (n: number) => db.castBallot(d, { leagueId: 'l1', round: 1, voterDid: BOB, ballot: { first: `a${n}`, second: `b${n}`, third: `c${n}` } });
  const out = await Promise.allSettled([attempt(1), attempt(2), attempt(3)]);
  assert.equal(out.filter((o) => o.status === 'fulfilled').length, 1);
  assert.equal(await db.countBallots(d, 'l1', 1), 1);
});

test('goals: setGoal ends the current goal and links supersedes atomically', async () => {
  const d = freshDb();
  await seedLeague(d, 'l1');
  const base = { ownerDid: BOB, leagueId: 'l1', period: 'weekly' as const };
  const g1 = await db.setGoal(d, { ...base, id: 'g1', uri: 'at://bob/goal/g1', text: 'Run 3 times', startsAt: '2027-01-04T00:00:00.000Z' });
  assert.equal(g1.isCurrent, true);
  assert.equal(g1.private, false);
  assert.deepEqual(g1.league, { id: 'l1', name: 'l1' });
  const g2 = await db.setGoal(d, { ...base, id: 'g2', uri: 'at://bob/goal/g2', text: 'Run 4 times', startsAt: '2027-01-11T00:00:00.000Z' });
  assert.equal(g2.supersedes, 'g1');
  assert.equal(g2.isCurrent, true);
  const old = (await db.getGoal(d, 'g1'))!;
  assert.equal(old.isCurrent, false);
  assert.equal(old.endsAt, '2027-01-11T00:00:00.000Z');
  await db.setGoal(d, { ...base, id: 'g3', uri: 'at://bob/goal/g3', text: 'Run 5 times', startsAt: '2027-01-18T00:00:00.000Z' });
  assert.deepEqual((await db.goalHistory(d, 'g3')).map((g) => g.id), ['g2', 'g1']);
  assert.deepEqual(await db.goalHistory(d, 'g1'), []);
  assert.equal((await db.getCurrentGoal(d, BOB, 'l1', 'weekly'))!.id, 'g3');
  // another owner / another period / private goal are independent
  await db.setGoal(d, { ownerDid: CARA, leagueId: 'l1', period: 'weekly', id: 'c1', uri: 'u-c1', text: 'x' });
  await db.setGoal(d, { ownerDid: BOB, leagueId: 'l1', period: 'quarterly', id: 'q1', uri: 'u-q1', text: 'Read', parentId: undefined });
  await db.setGoal(d, { ownerDid: BOB, period: 'weekly', id: 'p1', uri: 'u-p1', text: 'Call Grandma' });
  assert.equal((await db.getCurrentGoal(d, BOB, 'l1', 'weekly'))!.id, 'g3');
  assert.equal((await db.getCurrentGoal(d, BOB, undefined, 'weekly'))!.private, true);
  const p2 = await db.setGoal(d, { ownerDid: BOB, period: 'weekly', id: 'p2', uri: 'u-p2', text: 'Call Mom' });
  assert.equal(p2.supersedes, 'p1');
  assert.equal((await db.listOwnerGoals(d, BOB, { period: 'weekly', currentOnly: true })).length, 2);
  assert.equal((await db.listLeagueCurrentGoals(d, 'l1', 'weekly')).length, 2);
  // parent link
  const child = await db.setGoal(d, { ...base, id: 'g4', uri: 'u-g4', text: 'Run 6', parentId: 'q1' });
  assert.deepEqual(child.parent, { id: 'q1', period: 'quarterly', text: 'Read' });
});

test('goals: a failed insert leaves the old goal current (atomic)', async () => {
  const d = freshDb();
  await seedLeague(d, 'l1');
  const base = { ownerDid: BOB, leagueId: 'l1', period: 'weekly' as const };
  await db.setGoal(d, { ...base, id: 'g1', uri: 'u1', text: 'a' });
  await rejects(db.setGoal(d, { ...base, id: 'g2', uri: 'u1', text: 'b' }), db.DbConflictError); // duplicate URI
  const cur = (await db.getCurrentGoal(d, BOB, 'l1', 'weekly'))!;
  assert.equal(cur.id, 'g1');
  assert.equal(cur.endsAt, undefined);
  assert.equal(await db.getGoal(d, 'g2'), null);
});

test('goals: at most one current goal per owner+league+period (index)', async () => {
  const d = freshDb();
  const ins = (id: string, ends: string | null) =>
    db.run(d, `INSERT INTO goals_index (id, uri, owner_did, league_id, period, text, starts_at, ends_at, created_at) VALUES (?, ?, 'o', NULL, 'weekly', 't', 's', ?, 's')`, id, id, ends);
  await ins('a', null);
  await ins('b', 'e'); // ended goals are unlimited
  await assert.rejects(ins('c', null), /UNIQUE/);
});

test('check-ins: weekly unique per league+round+author; private ones are separate', async () => {
  const d = freshDb();
  await seedLeague(d, 'l1');
  await db.upsertActor(d, { did: BOB, handle: 'bob.test', displayName: 'Bob' });
  await db.setGoal(d, { ownerDid: BOB, leagueId: 'l1', period: 'weekly', id: 'g1', uri: 'ug1', text: 'Run 3 times' });
  const w = { authorDid: BOB, period: 'weekly' as const, leagueId: 'l1', round: 1, goalId: 'g1', mood: 'onTrack' as const, text: 'Done', links: ['https://x.test'], images: ['https://img/1.png'] };
  await db.putCheckin(d, { ...w, id: 'c1', uri: 'uc1', createdAt: '2027-01-05T00:00:00.000Z' });
  await rejects(db.putCheckin(d, { ...w, id: 'c2', uri: 'uc2' }), db.DbConflictError); // double check-in
  await db.putCheckin(d, { ...w, id: 'c3', uri: 'uc3', round: 2 }); // next round OK
  await db.putCheckin(d, { ...w, id: 'c4', uri: 'uc4', authorDid: CARA, createdAt: '2027-01-06T00:00:00.000Z' });
  const list = await db.listRoundCheckins(d, 'l1', 1, BOB);
  assert.deepEqual(list.map((c) => [c.id, c.isMine]), [['c1', true], ['c4', false]]);
  assert.deepEqual(list[0], {
    id: 'c1', uri: 'uc1', author: { did: BOB, handle: 'bob.test', displayName: 'Bob' }, period: 'weekly', leagueId: 'l1', round: 1,
    goal: { id: 'g1', text: 'Run 3 times' }, mood: 'onTrack', text: 'Done', links: ['https://x.test'], images: ['https://img/1.png'],
    createdAt: '2027-01-05T00:00:00.000Z', isMine: true,
  });
  assert.equal(await db.countRoundCheckins(d, 'l1', 1), 2);
  assert.deepEqual((await db.submittedDids(d, 'l1', 1)).sort(), [BOB, CARA]);
  assert.deepEqual(await db.checkedInRounds(d, 'l1', BOB), [1, 2]);
  assert.equal((await db.listGoalCheckins(d, 'g1', CARA)).length, 3);

  // monthly/quarterly: private, any number, never weekly-shaped
  const m = { authorDid: BOB, period: 'monthly' as const, goalId: 'g1', text: 'Month recap' };
  await db.putCheckin(d, { ...m, id: 'm1', uri: 'um1', createdAt: '2027-01-30T00:00:00.000Z' });
  await db.putCheckin(d, { ...m, id: 'm2', uri: 'um2', createdAt: '2027-02-28T00:00:00.000Z' });
  await db.putCheckin(d, { ...m, id: 'q1', uri: 'uq1', period: 'quarterly' });
  assert.deepEqual((await db.listPrivateCheckins(d, BOB, 'monthly')).map((c) => c.id), ['m2', 'm1']);
  assert.equal((await db.listPrivateCheckins(d, BOB)).length, 3);
  assert.equal((await db.getCheckin(d, 'm1', BOB))!.leagueId, undefined);
  assert.equal(await db.countRoundCheckins(d, 'l1', 1), 2); // private ones never count
  // shape rules
  await assert.rejects(db.putCheckin(d, { ...m, id: 'x1', uri: 'ux1', leagueId: 'l1' }), /CHECK/);
  await assert.rejects(db.putCheckin(d, { ...w, id: 'x2', uri: 'ux2', round: undefined, authorDid: CARA }), /CHECK/);
});

test('awards index', async () => {
  const d = freshDb();
  await seedLeague(d, 'l1', { name: 'Run Club' });
  await db.putAward(d, { id: 'a1', uri: 'ua1', leagueId: 'l1', subjectDid: BOB, title: 'Most consistent', awardedAt: '2027-02-01T00:00:00.000Z' });
  await db.putAward(d, { id: 'a2', uri: 'ua2', leagueId: 'l1', subjectDid: BOB, title: 'Best photo', description: 'Great', awardedAt: '2027-03-01T00:00:00.000Z' });
  await rejects(db.putAward(d, { id: 'a1', uri: 'ux', leagueId: 'l1', subjectDid: BOB, title: 'dup' }), db.DbConflictError);
  const mine = await db.listAwardsFor(d, BOB);
  assert.deepEqual(mine.map((a) => a.id), ['a2', 'a1']);
  assert.deepEqual(mine[0].league, { id: 'l1', name: 'Run Club' });
  assert.equal(mine[0].description, 'Great');
  assert.equal(mine[1].description, undefined);
  assert.equal((await db.listLeagueAwards(d, 'l1')).length, 2);
  assert.equal((await db.getAward(d, 'a1'))!.subject.did, BOB);
});

test('actor cache: upsert, bulk get, staleness', async () => {
  const d = freshDb();
  await db.upsertActor(d, { did: ALICE, handle: 'a.test', displayName: 'A', description: 'bio' }, '2027-01-01T00:00:00.000Z');
  await db.upsertActor(d, { did: ALICE, handle: 'a2.test' }, '2027-01-02T00:00:00.000Z'); // replaces, clears optional fields
  await db.upsertActor(d, { did: BOB, handle: 'b.test', pronouns: 'he/him' }, '2026-06-01T00:00:00.000Z');
  assert.deepEqual((await db.getActor(d, ALICE))!, { actor: { did: ALICE, handle: 'a2.test' }, fetchedAt: '2027-01-02T00:00:00.000Z' });
  const m = await db.getActors(d, [ALICE, BOB, CARA, ALICE]);
  assert.deepEqual([...m.keys()].sort(), [ALICE, BOB]);
  assert.deepEqual((await db.staleActors(d, [ALICE, BOB, CARA], '2027-01-01T00:00:00.000Z')).sort(), [BOB, CARA]);
  const many = Array.from({ length: 120 }, (_, i) => `did:plc:${i}`);
  assert.equal((await db.getActors(d, many)).size, 0);
});

test('resetIndex drops the index but keeps ballots, invites, leagues and schedules', async () => {
  const d = freshDb();
  await seedLeague(d, 'l1');
  await db.setGoal(d, { ownerDid: BOB, leagueId: 'l1', period: 'weekly', id: 'g1', uri: 'u', text: 't' });
  await db.putCheckin(d, { id: 'c1', uri: 'uc', authorDid: BOB, period: 'weekly', leagueId: 'l1', round: 1, goalId: 'g1', text: 't' });
  await db.putAward(d, { id: 'a1', uri: 'ua', leagueId: 'l1', subjectDid: BOB, title: 't' });
  await db.upsertActor(d, { did: BOB, handle: 'b' });
  await db.castBallot(d, { leagueId: 'l1', round: 1, voterDid: ALICE, ballot: { first: 'c1', second: 'c2', third: 'c3' } });
  await db.createInvite(d, { leagueId: 'l1', createdBy: ALICE, code: 'keep' });
  await db.setSchedule(d, { leagueId: 'l1', round: 1, checkinDueAt: '2027-01-08T00:00:00.000Z', votingClosesAt: '2027-01-09T00:00:00.000Z', setBy: ALICE });
  await db.resetIndex(d);
  assert.equal(await db.getGoal(d, 'g1'), null);
  assert.equal(await db.countRoundCheckins(d, 'l1', 1), 0);
  assert.equal((await db.listLeagueAwards(d, 'l1')).length, 0);
  assert.equal(await db.getActor(d, BOB), null);
  assert.equal(await db.countBallots(d, 'l1', 1), 1);
  assert.ok(await db.getInvite(d, 'keep'));
  assert.ok(await db.getSchedule(d, 'l1', 1));
  assert.ok(await db.getLeague(d, 'l1'));
});

let failed = 0;
for (const [name, fn] of tests) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${name}\n`, e);
  }
}
if (failed) {
  console.error(`${failed} of ${tests.length} db tests failed`);
  process.exit(1);
}
console.log(`db tests passed (${tests.length})`);
