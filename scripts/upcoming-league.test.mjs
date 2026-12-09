import assert from 'node:assert/strict';
import test from 'node:test';
import { roundStatus } from '../api/src/rounds/status.ts';
import { ctaPill, leagueProgress, shortDate, weekLabel } from '../src/lib/format.ts';

test('league cards and progress change when the first round starts', () => {
  const startsAt = '2026-12-14T00:00:00.000Z';
  const start = Date.parse(startsAt);
  const times = { startsAt: start, checkinDueAt: start + 86400000, votingClosesAt: start + 172800000 };
  const firstRound = {
    n: 1, of: 4, startsAt,
    checkinDueAt: new Date(times.checkinDueAt).toISOString(),
    votingClosesAt: new Date(times.votingClosesAt).toISOString(),
  };
  const upcoming = { ...firstRound, status: roundStatus(times, start - 1) };
  assert.deepEqual(ctaPill('done', upcoming), { label: `Starts ${shortDate(startsAt)}`, tone: 'neutral' });
  assert.equal(weekLabel(upcoming), '4 weekly rounds');
  assert.equal(leagueProgress(upcoming), 0);

  const active = { ...firstRound, status: roundStatus(times, start) };
  assert.match(ctaPill('checkin', active).label, /^Check in by /);
  assert.equal(ctaPill('done', active).label, 'All done this week');
  assert.equal(weekLabel(active), 'Week 1 of 4');
  assert.equal(leagueProgress(active), 0.25);
});
