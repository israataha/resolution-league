// Tests for the pure rounds, voting and standings logic. Run: npm run test:rounds
import assert from 'node:assert/strict';
import type { RoundStatus } from '../src/contract';
import * as R from '../src/rounds';

let failures = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL ${name}\n     ${(e as Error).message.split('\n').join('\n     ')}`);
  }
}

const { DAY, HOUR } = R;
const START = Date.parse('2027-01-04T00:00:00Z'); // a Monday
const league: R.League = { startsAt: START, duration: 'quarter' };
const iso = (t: number) => new Date(t).toISOString();
const r1 = { due: START + 6 * DAY + 21 * HOUR, close: START + 9 * DAY + 21 * HOUR };

// ---------- status ----------
test('status at every boundary instant (each boundary belongs to the later phase)', () => {
  const t = { startsAt: START, checkinDueAt: r1.due, votingClosesAt: r1.close };
  const cases: [string, number, string][] = [
    ['1ms before start', START - 1, 'upcoming'],
    ['exactly start', START, 'checkin'],
    ['1ms before check-in deadline', r1.due - 1, 'checkin'],
    ['exactly check-in deadline', r1.due, 'voting'],
    ['1ms before voting close', r1.close - 1, 'voting'],
    ['exactly voting close', r1.close, 'closed'],
    ['long after', r1.close + 99 * DAY, 'closed'],
  ];
  for (const [label, now, want] of cases) assert.equal(R.roundStatus(t, now), want, label);
});

test('currentRoundN: newest started round, 1 when none started', () => {
  const rs = (s: RoundStatus[]) => s.map((status, i) => ({ n: i + 1, status }));
  assert.equal(R.currentRoundN(rs(['upcoming', 'upcoming'])), 1);
  assert.equal(R.currentRoundN(rs(['closed', 'voting', 'checkin', 'upcoming'])), 3);
  assert.equal(R.currentRoundN(rs(['closed', 'closed'])), 2);
});

// ---------- schedule defaults ----------
test('default schedule: Sunday 21:00 check-ins, following Wednesday 21:00 voting', () => {
  const info = R.roundInfo(league, 1, undefined, START);
  assert.equal(info.startsAt, '2027-01-04T00:00:00.000Z');
  assert.equal(info.checkinDueAt, '2027-01-10T21:00:00.000Z'); // Sunday
  assert.equal(info.votingOpensAt, info.checkinDueAt);
  assert.equal(info.votingClosesAt, '2027-01-13T21:00:00.000Z'); // Wednesday
  assert.equal(info.customSchedule, false);
  assert.equal(new Date(info.checkinDueAt).getUTCDay(), 0);
  assert.equal(new Date(info.votingClosesAt).getUTCDay(), 3);
});

test('custom schedule replaces the defaults for that round only', () => {
  const custom = { checkinDueAt: START + 5 * DAY, votingClosesAt: START + 8 * DAY };
  const info = R.roundInfo(league, 1, custom, START);
  assert.equal(info.checkinDueAt, iso(custom.checkinDueAt));
  assert.equal(info.votingOpensAt, iso(custom.checkinDueAt));
  assert.equal(info.votingClosesAt, iso(custom.votingClosesAt));
  assert.equal(info.customSchedule, true);
  const all = R.allRounds(league, new Map([[1, custom]]), START);
  assert.equal(all[0].customSchedule, true);
  assert.equal(all[1].customSchedule, false);
});

test('round counts: month 4, quarter 13, annual 52, each a week apart', () => {
  for (const [duration, count] of [['month', 4], ['quarter', 13], ['annual', 52]] as const) {
    const all = R.allRounds({ startsAt: START, duration }, new Map(), START);
    assert.equal(all.length, count);
    assert.ok(all.every((r) => r.of === count));
    all.forEach((r, i) => assert.equal(Date.parse(r.startsAt), START + i * 7 * DAY));
    assert.equal(R.isValidRound(duration, count), true);
    assert.equal(R.isValidRound(duration, count + 1), false);
  }
  for (const bad of [0, -1, 1.5, NaN]) assert.equal(R.isValidRound('month', bad), false);
});

test('annual league: round 52 starts 51 weeks in and is closed after its voting window', () => {
  const annual: R.League = { startsAt: START, duration: 'annual' };
  const last = R.roundInfo(annual, 52, undefined, START);
  assert.equal(Date.parse(last.startsAt), START + 51 * 7 * DAY);
  assert.equal(last.status, 'upcoming');
  const after = Date.parse(last.votingClosesAt);
  assert.equal(R.roundInfo(annual, 52, undefined, after - 1).status, 'voting');
  assert.equal(R.roundInfo(annual, 52, undefined, after).status, 'closed');
  // Three days into week 52, rounds 1-51 are closed (51's voting ended 2d21h in)
  const all = R.allRounds(annual, new Map(), START + 51 * 7 * DAY + 3 * DAY);
  assert.equal(all.filter((r) => r.status === 'closed').length, 51);
  assert.equal(all[49].status, 'closed');
  assert.equal(all[51].status, 'checkin');
});

test('week boundaries across DST changes stay on UTC (no shift)', () => {
  // US spring forward 2027-03-14, EU 2027-03-28, EU fall back 2027-10-31, US 2027-11-07
  const annual: R.League = { startsAt: START, duration: 'annual' };
  for (const r of R.allRounds(annual, new Map(), START)) {
    assert.ok(r.startsAt.endsWith('T00:00:00.000Z'), `round ${r.n} start ${r.startsAt}`);
    assert.ok(r.checkinDueAt.endsWith('T21:00:00.000Z'), `round ${r.n} due ${r.checkinDueAt}`);
    assert.ok(r.votingClosesAt.endsWith('T21:00:00.000Z'), `round ${r.n} close ${r.votingClosesAt}`);
    assert.equal(new Date(r.startsAt).getUTCDay(), 1);
    assert.equal(Date.parse(r.checkinDueAt) - Date.parse(r.startsAt), 6 * DAY + 21 * HOUR);
  }
  const r10 = R.roundInfo(annual, 11, undefined, START); // week of 2027-03-15, right after the US change
  assert.equal(r10.startsAt, '2027-03-15T00:00:00.000Z');
  const week = R.roundInfo(annual, 10, undefined, START); // contains 2027-03-14
  assert.equal(week.checkinDueAt, '2027-03-14T21:00:00.000Z');
  assert.equal(Date.parse(r10.startsAt) - Date.parse(week.startsAt), 7 * DAY);
});

// ---------- schedule validation ----------
const NOW_R1 = START + 2 * DAY; // round 1 in check-in
const NOW_VOTING = r1.due + HOUR; // round 1 in voting
const body = (checkin: number, voting: number) => ({ checkinDueAt: iso(checkin), votingClosesAt: iso(voting) });

test('validateSchedule: accepts and rejects with the right error code', () => {
  type Case = [string, number, number, number, R.CustomSchedule | undefined, any, 'ok' | 'invalid_request' | 'round_closed'];
  const cases: Case[] = [
    // label, round, now, ..., body
    ['valid custom times', 1, NOW_R1, 0, undefined, body(START + 5 * DAY, START + 8 * DAY), 'ok'],
    ['checkin exactly at start+7d', 1, NOW_R1, 0, undefined, body(START + 7 * DAY, START + 9 * DAY), 'ok'],
    ['checkin 1ms after start+7d', 1, NOW_R1, 0, undefined, body(START + 7 * DAY + 1, START + 9 * DAY), 'invalid_request'],
    ['checkin exactly at start', 1, NOW_R1, 0, undefined, body(START, START + 3 * DAY), 'invalid_request'],
    ['checkin 1ms after start', 1, START - DAY, 0, undefined, body(START + 1, START + 3 * DAY), 'ok'],
    ['voting equals checkin', 1, NOW_R1, 0, undefined, body(START + 5 * DAY, START + 5 * DAY), 'invalid_request'],
    ['voting before checkin', 1, NOW_R1, 0, undefined, body(START + 5 * DAY, START + 4 * DAY), 'invalid_request'],
    ['voting exactly checkin+7d', 1, NOW_R1, 0, undefined, body(START + 5 * DAY, START + 12 * DAY), 'ok'],
    ['voting 1ms past checkin+7d', 1, NOW_R1, 0, undefined, body(START + 5 * DAY, START + 12 * DAY + 1), 'invalid_request'],
    ['timezone missing', 1, NOW_R1, 0, undefined, { ...body(START + 5 * DAY, START + 8 * DAY), checkinDueAt: iso(START + 5 * DAY).slice(0, -1) }, 'invalid_request'],
    ['HTTP date', 1, NOW_R1, 0, undefined, { ...body(START + 5 * DAY, START + 8 * DAY), votingClosesAt: new Date(START + 8 * DAY).toUTCString() }, 'invalid_request'],
    ['explicit offset', 1, NOW_R1, 0, undefined, { ...body(START + 5 * DAY, START + 8 * DAY), votingClosesAt: iso(START + 8 * DAY + HOUR).replace('Z', '+01:00') }, 'ok'],
    ['garbage dates', 1, NOW_R1, 0, undefined, { checkinDueAt: 'nope', votingClosesAt: 'x' }, 'invalid_request'],
    ['missing body', 1, NOW_R1, 0, undefined, null, 'invalid_request'],
    ['non-string fields', 1, NOW_R1, 0, undefined, { checkinDueAt: 5, votingClosesAt: 6 }, 'invalid_request'],
    ['checkin deadline moved into the past while collecting', 1, NOW_R1, 0, undefined, body(NOW_R1 - HOUR, NOW_R1 + DAY), 'invalid_request'],
    ['checkin deadline exactly now', 1, NOW_R1, 0, undefined, body(NOW_R1, NOW_R1 + DAY), 'invalid_request'],
    ['upcoming round can be scheduled', 5, START, 0, undefined, body(START + 4 * 7 * DAY + 3 * DAY, START + 4 * 7 * DAY + 6 * DAY), 'ok'],
    // voting phase: only votingClosesAt can change, and stays in the future
    ['voting: move votingClosesAt later', 1, NOW_VOTING, 0, undefined, body(r1.due, r1.close + 2 * DAY), 'ok'],
    ['voting: move votingClosesAt earlier but future', 1, NOW_VOTING, 0, undefined, body(r1.due, NOW_VOTING + HOUR), 'ok'],
    ['voting: votingClosesAt exactly now', 1, NOW_VOTING, 0, undefined, body(r1.due, NOW_VOTING), 'invalid_request'],
    ['voting: votingClosesAt in the past', 1, NOW_VOTING, 0, undefined, body(r1.due, NOW_VOTING - HOUR), 'invalid_request'],
    ['voting: checkinDueAt changed', 1, NOW_VOTING, 0, undefined, body(r1.due - DAY, r1.close), 'round_closed'],
    ['voting with a custom checkin: unchanged is fine', 1, START + 5 * DAY + HOUR, 0, { checkinDueAt: START + 5 * DAY, votingClosesAt: START + 8 * DAY }, body(START + 5 * DAY, START + 9 * DAY), 'ok'],
    // closed
    ['closed round', 1, r1.close, 0, undefined, body(START + 5 * DAY, START + 8 * DAY), 'round_closed'],
    ['closed round with an invalid body is still round_closed', 1, r1.close + DAY, 0, undefined, { checkinDueAt: 'x' }, 'round_closed'],
  ];
  for (const [label, n, now, , current, b, want] of cases) {
    const res = R.validateSchedule(league, n, current, b, now);
    assert.equal(res.ok ? 'ok' : res.code, want, label);
    if (res.ok) {
      assert.equal(res.checkinDueAt, Date.parse(b.checkinDueAt), label);
      assert.equal(res.votingClosesAt, Date.parse(b.votingClosesAt), label);
    } else {
      assert.ok(res.message.length > 0, label);
    }
  }
});

// ---------- ballots ----------
const entries = [
  { id: 'c1', author: 'a' },
  { id: 'c2', author: 'b' },
  { id: 'c3', author: 'c' },
  { id: 'c4', author: 'd' },
  { id: 'c5', author: 'me' },
];
const vote = (over: Partial<Parameters<typeof R.validateBallot>[0]> = {}) =>
  R.validateBallot({
    body: { first: 'c1', second: 'c2', third: 'c3' },
    voter: 'me',
    status: 'voting',
    checkins: entries,
    alreadyVoted: false,
    ...over,
  });

test('validateBallot: valid ballot returns the picks', () => {
  const res = vote();
  assert.deepEqual(res, { ok: true, first: 'c1', second: 'c2', third: 'c3' });
});

test('validateBallot: every failure maps to its code', () => {
  const cases: [string, Parameters<typeof vote>[0], string][] = [
    ['duplicate picks', { body: { first: 'c1', second: 'c1', third: 'c2' } }, 'invalid_request'],
    ['all the same', { body: { first: 'c1', second: 'c1', third: 'c1' } }, 'invalid_request'],
    ['own check-in', { body: { first: 'c5', second: 'c2', third: 'c3' } }, 'invalid_request'],
    ['unknown check-in (other round)', { body: { first: 'zz', second: 'c2', third: 'c3' } }, 'invalid_request'],
    ['missing pick', { body: { first: 'c1', second: 'c2' } }, 'invalid_request'],
    ['non-string pick', { body: { first: 1, second: 'c2', third: 'c3' } }, 'invalid_request'],
    ['null body', { body: null }, 'invalid_request'],
    ['only two others available', { checkins: entries.slice(0, 2).concat(entries[4]) }, 'invalid_request'],
    ['already voted', { alreadyVoted: true }, 'conflict'],
    ['round in check-in', { status: 'checkin' }, 'round_closed'],
    ['round upcoming', { status: 'upcoming' }, 'round_closed'],
    ['round closed', { status: 'closed' }, 'round_closed'],
    ['not voting beats already voted', { status: 'closed', alreadyVoted: true }, 'round_closed'],
    ['already voted beats a bad body', { alreadyVoted: true, body: null }, 'conflict'],
  ];
  for (const [label, over, want] of cases) {
    const res = vote(over);
    assert.equal(res.ok ? 'ok' : res.code, want, label);
  }
});

test('validateBallot: exactly three others is enough', () => {
  const res = vote({ checkins: [entries[0], entries[1], entries[2], entries[4]] });
  assert.equal(res.ok, true);
});

// ---------- results ----------
const ci = (id: string, author: string, createdAt: number) => ({ id, author, createdAt });
const ballot = (first: string, second: string, third: string) => ({ first, second, third });

test('scoreRound: 3/2/1 points, best first', () => {
  const cs = [ci('c1', 'a', 1), ci('c2', 'b', 2), ci('c3', 'c', 3), ci('c4', 'd', 4)];
  const res = R.scoreRound(cs, [ballot('c3', 'c2', 'c1'), ballot('c3', 'c1', 'c2')]);
  assert.deepEqual(
    res.map((r) => [r.checkinId, r.points, r.place]),
    [['c3', 6, 1], ['c1', 3, 2], ['c2', 3, 2], ['c4', 0, 4]],
  );
});

test('scoreRound: ties share a place, ordered by earlier check-in, then id', () => {
  const cs = [ci('c9', 'a', 50), ci('c2', 'b', 10), ci('c1', 'c', 10), ci('c3', 'd', 5)];
  const res = R.scoreRound(cs, []);
  assert.deepEqual(res.map((r) => r.checkinId), ['c3', 'c1', 'c2', 'c9']);
  assert.ok(res.every((r) => r.place === 1 && r.points === 0));
});

test('scoreRound: place pattern 1,2,2,4 and 1,1,3', () => {
  const cs = [ci('a', 'a', 1), ci('b', 'b', 2), ci('c', 'c', 3), ci('d', 'd', 4)];
  const r = R.scoreRound(cs, [ballot('a', 'b', 'd'), ballot('a', 'c', 'x')]); // a6 b2 c2 d1
  assert.deepEqual(r.map((x) => [x.checkinId, x.points, x.place]), [['a', 6, 1], ['b', 2, 2], ['c', 2, 2], ['d', 1, 4]]);
  const r2 = R.scoreRound(cs, [ballot('a', 'b', 'c'), ballot('b', 'a', 'c')]);
  assert.deepEqual(r2.map((x) => x.place), [1, 1, 3, 4]);
});

test('scoreRound: empty round, and ballots for unknown check-ins are ignored', () => {
  assert.deepEqual(R.scoreRound([], []), []);
  assert.deepEqual(R.scoreRound([], [ballot('x', 'y', 'z')]), []);
  const res = R.scoreRound([ci('c1', 'a', 1), ci('c2', 'b', 2), ci('c3', 'c', 3)], [ballot('x', 'c2', 'c1')]);
  assert.deepEqual(res.map((r) => [r.checkinId, r.points]), [['c2', 2], ['c1', 1], ['c3', 0]]);
});

test('roundWinner: only when the top score is above zero', () => {
  assert.equal(R.roundWinner([]), undefined);
  assert.equal(R.roundWinner(R.scoreRound([ci('c1', 'a', 1), ci('c2', 'b', 2)], [])), undefined);
  const res = R.scoreRound([ci('c1', 'a', 1), ci('c2', 'b', 2), ci('c3', 'c', 3)], [ballot('c2', 'c1', 'c3')]);
  assert.equal(R.roundWinner(res)?.authorDid, 'b');
  // tied top: the earlier check-in is displayed
  const tied = R.scoreRound([ci('c1', 'a', 5), ci('c2', 'b', 1), ci('c3', 'c', 9)], [ballot('c1', 'c3', 'c2'), ballot('c2', 'c3', 'c1')]);
  assert.deepEqual(tied.map((r) => r.points), [4, 4, 4]);
  assert.equal(R.roundWinner(tied)?.authorDid, 'b');
});

// ---------- standings ----------
const res = (...rows: [string, number, number][]): R.ResultRow[] =>
  rows.map(([authorDid, points, place]) => ({ checkinId: `c-${authorDid}`, authorDid, points, place }));

test('computeStandings: sums closed rounds, ranks 1,2,2,4, zero-point members included', () => {
  const s = R.computeStandings(['a', 'b', 'c', 'd', 'e'], [
    { n: 1, results: res(['a', 6, 1], ['b', 3, 2], ['c', 2, 3]) },
    { n: 2, results: res(['b', 5, 1], ['a', 3, 2], ['c', 1, 3]) },
  ]);
  assert.equal(s.throughRound, 2);
  assert.deepEqual(s.rows.map((r) => [r.did, r.points, r.rank, r.roundWins]), [
    ['a', 9, 1, 1],
    ['b', 8, 2, 1],
    ['c', 3, 3, 0],
    ['d', 0, 4, 0],
    ['e', 0, 4, 0],
  ]);
});

test('roundWinners: everyone tied for first, only if they scored', () => {
  assert.deepEqual(R.roundWinners(res(['a', 4, 1], ['b', 4, 1], ['c', 1, 3])).map((r) => r.authorDid), ['a', 'b']);
  assert.deepEqual(R.roundWinners(res(['a', 0, 1], ['b', 0, 1])), []);
  assert.deepEqual(R.roundWinners([]), []);
});

test('computeStandings: 1,2,2,4 rank pattern', () => {
  const s = R.computeStandings(['a', 'b', 'c', 'd'], [
    { n: 1, results: res(['a', 9, 1], ['b', 5, 2], ['c', 5, 2], ['d', 1, 4]) },
  ]);
  assert.deepEqual(s.rows.map((r) => r.rank), [1, 2, 2, 4]);
});

test('computeStandings: tied round winners each get a win; a scoreless round has none', () => {
  const s = R.computeStandings(['a', 'b'], [
    { n: 1, results: res(['a', 4, 1], ['b', 4, 1]) },
    { n: 2, results: res(['a', 0, 1], ['b', 0, 1]) },
  ]);
  assert.deepEqual(s.rows.map((r) => [r.did, r.points, r.rank, r.roundWins]), [['a', 4, 1, 1], ['b', 4, 1, 1]]);
});

test('computeStandings: no closed rounds, empty rounds, throughRound is the highest closed n', () => {
  const none = R.computeStandings(['a', 'b'], []);
  assert.equal(none.throughRound, 0);
  assert.deepEqual(none.rows.map((r) => [r.points, r.rank]), [[0, 1], [0, 1]]);
  const empty = R.computeStandings(['a'], [{ n: 3, results: [] }, { n: 1, results: [] }]);
  assert.equal(empty.throughRound, 3);
  assert.equal(R.computeStandings([], []).rows.length, 0);
});

test('computeStandings: a former member who scored still appears', () => {
  const s = R.computeStandings(['a'], [{ n: 1, results: res(['gone', 3, 1], ['a', 1, 2]) }]);
  assert.deepEqual(s.rows.map((r) => r.did), ['gone', 'a']);
});

test('computeStandings: 52-round annual league', () => {
  const rounds = Array.from({ length: 52 }, (_, i) => ({
    n: i + 1,
    results: res(i % 2 ? ['a', 5, 1] : ['b', 5, 1], ['c', 1, 2]),
  }));
  const s = R.computeStandings(['a', 'b', 'c'], rounds);
  assert.equal(s.throughRound, 52);
  assert.deepEqual(s.rows.map((r) => [r.did, r.points, r.rank, r.roundWins]), [
    ['a', 130, 1, 26],
    ['b', 130, 1, 26],
    ['c', 52, 3, 0],
  ]);
});

// ---------- CTA decision tree ----------
const cr = (n: number, status: R.CtaRound['status'], authors: string[] = [], iVoted = false): R.CtaRound => ({
  n,
  status,
  checkinAuthors: authors,
  iVoted,
});

test('nextAction decision tree', () => {
  const cases: [string, R.CtaRound[], { cta: string; n: number }][] = [
    ['vote: voting, not voted, others checked in', [cr(1, 'voting', ['a', 'me']), cr(2, 'checkin')], { cta: 'vote', n: 1 }],
    ['vote beats check-in', [cr(1, 'voting', ['a']), cr(2, 'checkin', [])], { cta: 'vote', n: 1 }],
    ['vote even if I did not check in', [cr(1, 'voting', ['a'])], { cta: 'vote', n: 1 }],
    ['already voted -> check-in', [cr(1, 'voting', ['a'], true), cr(2, 'checkin')], { cta: 'checkin', n: 2 }],
    ['voting but only my own check-in -> not vote', [cr(1, 'voting', ['me'])], { cta: 'done', n: 1 }],
    ['voting with no check-ins -> not vote', [cr(1, 'voting', [])], { cta: 'done', n: 1 }],
    ['check-in open, not checked in', [cr(1, 'closed', ['a']), cr(2, 'checkin', ['a'])], { cta: 'checkin', n: 2 }],
    ['check-in open, already checked in', [cr(1, 'closed'), cr(2, 'checkin', ['me'])], { cta: 'done', n: 2 }],
    ['nothing started yet', [cr(1, 'upcoming'), cr(2, 'upcoming')], { cta: 'done', n: 1 }],
    ['all closed', [cr(1, 'closed', ['a']), cr(2, 'closed', ['a'])], { cta: 'done', n: 2 }],
    ['oldest voting round is picked first', [cr(1, 'voting', ['a']), cr(2, 'voting', ['a']), cr(3, 'checkin')], { cta: 'vote', n: 1 }],
    ['voted in the older, vote the newer', [cr(1, 'voting', ['a'], true), cr(2, 'voting', ['a'])], { cta: 'vote', n: 2 }],
    ['no rounds', [], { cta: 'done', n: 1 }],
  ];
  for (const [label, rounds, want] of cases) assert.deepEqual(R.nextAction(rounds, 'me'), want, label);
});

console.log(failures ? `\n${failures} failed` : '\nAll rounds tests passed');
process.exit(failures ? 1 : 0);
