import assert from 'node:assert/strict';
import { leagueDeadlines } from '../src/lib/leagueDeadlines.ts';
import { roundCountFor, WEEK } from '../api/src/rounds/schedule.ts';

process.env.TZ = 'America/Los_Angeles';
const start = new Date(2027, 0, 4);
const fri = { weekday: 5, time: '18:30' }, mon = { weekday: 1, time: '12:00' };
for (const duration of ['month', 'quarter', 'annual']) {
  for (const [check, vote] of [[fri, mon], [{ weekday: 0, time: '21:00' }, { weekday: 3, time: '21:00' }]]) {
    const { schedules } = leagueDeadlines(start, duration, check, vote);
    assert.equal(schedules?.length, roundCountFor[duration]);
    for (const [i, schedule] of schedules.entries()) {
      const due = new Date(schedule.checkinDueAt), close = new Date(schedule.votingClosesAt);
      for (const [date, selection] of [[due, check], [close, vote]]) {
        assert.equal(date.getDay(), selection.weekday);
        assert.equal(date.getHours(), Number(selection.time.split(':')[0]));
        assert.equal(date.getMinutes(), Number(selection.time.split(':')[1]));
      }
      const boundary = +start + i * WEEK;
      assert.ok(+due > boundary && +due <= boundary + WEEK && +close > +due && +close <= +due + WEEK);
    }
  }
}
assert.ok(leagueDeadlines(start, 'annual', { weekday: 0, time: '02:30' }, mon).error, 'spring gap rejected');
assert.ok(leagueDeadlines(start, 'annual', { weekday: 1, time: '00:30' }, mon).error, 'deadline before fixed round start after spring shift rejected');
assert.ok(leagueDeadlines(start, 'annual', fri, fri).error, '169-hour fall voting interval rejected');
assert.ok(leagueDeadlines(start, 'month', fri, fri).schedules, 'equal weekly slot advances to next week');
assert.ok(leagueDeadlines(start, 'month', fri, { weekday: 5, time: '19:00' }).schedules, 'later same-day vote');
for (const invalid of [{ weekday: -1, time: '20:00' }, { weekday: 7, time: '20:00' }, { weekday: 1, time: '24:00' }, { weekday: 1, time: '12:60' }]) {
  assert.ok(leagueDeadlines(start, 'month', invalid, mon).error);
}
console.log('Monthly, quarterly and annual calendars, default deadlines, DST transition bounds, invalid clocks and same-day votes passed.');

const kolkata = leagueDeadlines(start, 'month', fri, mon, 'Asia/Kolkata');
assert.equal(kolkata.startsAt, '2027-01-03T18:30:00.000Z');
assert.equal(kolkata.schedules?.[0].checkinDueAt, '2027-01-08T13:00:00.000Z');
assert.equal(kolkata.schedules?.[0].votingClosesAt, '2027-01-11T06:30:00.000Z');
