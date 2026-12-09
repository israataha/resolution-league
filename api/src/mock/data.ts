import { readingGoalsByDuration } from '../theme-goals';
import { OFFICIAL_LEAGUE_CREATOR_DID } from '../league-policy';
// In-memory sample data for the mock API. It matches the screen mockups.
// State lives in module memory, so it resets when the Worker restarts.

import type { Actor, Duration, LeagueMode, Period, Theme, Visibility, RoundInfo } from '../contract';
import * as R from '../rounds';

const DAY = 24 * 60 * 60 * 1000;

/** Monday 00:00 UTC of the current week. */
function thisMonday(): number {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  const dow = (d.getUTCDay() + 6) % 7; // Mon = 0
  return d.getTime() - dow * DAY;
}

/**
 * The mock's clock is pinned to Tuesday noon UTC of the current week, so the
 * sample leagues are always in the same state as the mockups.
 */
export const MONDAY = thisMonday();
export const NOW = MONDAY + 1.5 * DAY;
export const iso = (t: number) => new Date(t).toISOString();

export const roundCountFor = R.roundCountFor;

// ---------- people ----------

export const ME_DID = 'did:plc:mockyou000000000000000';
const actor = (name: string, did: string): Actor => ({
  did,
  handle: `${name.toLowerCase()}.bsky.social`,
  displayName: name,
});
export const people: Record<string, Actor> = {
  [ME_DID]: { did: ME_DID, handle: 'you.bsky.social', displayName: 'You' },
  'did:plc:mockalex000000000000000': actor('Alex', 'did:plc:mockalex000000000000000'),
  'did:plc:mockpriya00000000000000': actor('Priya', 'did:plc:mockpriya00000000000000'),
  'did:plc:mocksam0000000000000000': actor('Sam', 'did:plc:mocksam0000000000000000'),
  'did:plc:mockjordan0000000000000': actor('Jordan', 'did:plc:mockjordan0000000000000'),
  'did:plc:mocklee0000000000000000': actor('Lee', 'did:plc:mocklee0000000000000000'),
};
const [YOU, ALEX, PRIYA, SAM, JORDAN, LEE] = Object.keys(people);
people[OFFICIAL_LEAGUE_CREATOR_DID] = {
  did: OFFICIAL_LEAGUE_CREATOR_DID, handle: 'resolutionleague.com', displayName: 'Resolution League',
};

// These handles resolve only in the local rehearsal. The mock still accepts any
// other handle as the original sample user.
const demoActor = (name: string): Actor => ({
  did: `did:plc:mockdemo${name.toLowerCase()}`,
  displayName: name,
  handle: `${name.toLowerCase()}.demo.test`,
});
export const demoPeople = ['Brittany', 'Israa', 'Carter'].map(demoActor);
const [brittany, israa, carter] = demoPeople;
for (const actor of demoPeople) people[actor.did] = actor;

// ---------- themes ----------

export const themes: Theme[] = [
  { id: 'reading', name: 'Reading', category: 'reading', sharedGoal: readingGoalsByDuration.quarter, sharedGoals: readingGoalsByDuration },
  { id: 'fitness', name: 'Fitness', category: 'fitness', sharedGoal: 'Move for 30 minutes every day' },
  { id: 'writing', name: 'Writing', category: 'writing', sharedGoal: 'Write 500 words a day' },
];
const theme = (id: string) => themes.find((t) => t.id === id)!;

// ---------- leagues ----------

export interface MockLeague {
  id: string;
  name: string;
  description: string;
  icon?: string;
  duration: Duration;
  mode: LeagueMode;
  theme?: Theme;
  sharedGoal?: string;
  visibility: Visibility;
  startsAt: number;
  admin: string;
  members: string[];
}

export const leagues: MockLeague[] = [
  {
    id: 'reading',
    name: 'Reading League',
    description: 'Everyone reads 4 books this quarter.',
    duration: 'quarter',
    mode: 'theme',
    theme: theme('reading'),
    sharedGoal: 'Read 4 books this quarter',
    visibility: 'open',
    startsAt: MONDAY - 14 * DAY,
    admin: PRIYA,
    members: [YOU, ALEX, PRIYA, SAM, JORDAN, LEE],
  },
  {
    id: 'runclub',
    name: 'Run Club',
    description: 'Set your own running goal for the month.',
    duration: 'month',
    mode: 'ownGoals',
    visibility: 'inviteOnly',
    startsAt: MONDAY - 14 * DAY,
    admin: SAM,
    members: [YOU, ALEX, PRIYA, SAM, JORDAN],
  },
  {
    id: 'writers27',
    name: '2027 Writers',
    description: 'A year of writing goals.',
    duration: 'annual',
    mode: 'ownGoals',
    visibility: 'inviteOnly',
    startsAt: MONDAY,
    admin: YOU,
    members: [YOU, ALEX, LEE],
  },
  // Open leagues you are not in (Find leagues)
  {
    id: 'readingwinter',
    name: 'Reading League: Winter',
    description: 'Read 4 books this quarter, together.',
    duration: 'quarter',
    mode: 'theme',
    theme: theme('reading'),
    sharedGoal: 'Read 4 books this quarter',
    visibility: 'open',
    startsAt: MONDAY + 21 * DAY,
    admin: OFFICIAL_LEAGUE_CREATOR_DID,
    members: [OFFICIAL_LEAGUE_CREATOR_DID, PRIYA, SAM],
  },
  {
    id: 'moveeveryday',
    name: 'Move Every Day',
    description: 'Thirty minutes of movement a day.',
    duration: 'month',
    mode: 'theme',
    theme: theme('fitness'),
    sharedGoal: 'Move for 30 minutes every day',
    visibility: 'open',
    startsAt: MONDAY + 14 * DAY,
    admin: OFFICIAL_LEAGUE_CREATOR_DID,
    members: [OFFICIAL_LEAGUE_CREATOR_DID, JORDAN, LEE],
  },
  {
    id: 'words500',
    name: '500 Words a Day',
    description: 'Write 500 words a day.',
    duration: 'month',
    mode: 'theme',
    theme: theme('writing'),
    sharedGoal: 'Write 500 words a day',
    visibility: 'open',
    startsAt: MONDAY + 14 * DAY,
    admin: OFFICIAL_LEAGUE_CREATOR_DID,
    members: [OFFICIAL_LEAGUE_CREATOR_DID, LEE],
  },
  {
    id: 'big2027',
    name: 'Big 2027 Goals',
    description: 'Bring your own goal for the year.',
    duration: 'annual',
    mode: 'ownGoals',
    visibility: 'open',
    startsAt: MONDAY + 21 * DAY,
    admin: OFFICIAL_LEAGUE_CREATOR_DID,
    members: [OFFICIAL_LEAGUE_CREATOR_DID, ALEX],
  },
  // A finished league, for the profile
  {
    id: 'novmove',
    name: 'Move Every Day: November',
    description: 'Thirty minutes of movement a day.',
    duration: 'month',
    mode: 'theme',
    theme: theme('fitness'),
    sharedGoal: 'Move for 30 minutes every day',
    visibility: 'open',
    startsAt: MONDAY - 42 * DAY,
    admin: JORDAN,
    members: [YOU, ALEX, PRIYA, JORDAN, LEE],
  },
];

// ---------- rounds ----------

/** Admin-chosen times per round, keyed `${leagueId}:${n}`. Rounds without one use the defaults. */
export const schedules = new Map<string, { checkinDueAt: number; votingClosesAt: number }>();

export function round(l: MockLeague, n: number): RoundInfo {
  return R.roundInfo(l, n, schedules.get(`${l.id}:${n}`), NOW);
}

export function rounds(l: MockLeague): RoundInfo[] {
  return Array.from({ length: roundCountFor[l.duration] }, (_, i) => round(l, i + 1));
}

/** Newest round that has started (1 if none has). */
export const currentRoundN = (l: MockLeague): number => R.currentRoundN(rounds(l));

// ---------- goals ----------

export interface MockGoal {
  id: string;
  owner: string;
  leagueId?: string;
  period: Period;
  text: string;
  category?: string;
  startsAt: number;
  endsAt?: number;
  supersedes?: string;
  parentId?: string;
}

let goalSeq = 100;
export const nextGoalId = () => `g${++goalSeq}`;

export const goals: MockGoal[] = [
  // You
  { id: 'g1', owner: YOU, leagueId: 'reading', period: 'quarterly', text: 'Read 4 books this quarter', category: 'reading', startsAt: MONDAY - 14 * DAY },
  { id: 'g2', owner: YOU, leagueId: 'reading', period: 'weekly', text: 'Read 100 pages', category: 'reading', startsAt: MONDAY, parentId: 'g1' },
  { id: 'g3', owner: YOU, leagueId: 'runclub', period: 'monthly', text: 'Run a 10K by the end of the month', category: 'fitness', startsAt: MONDAY - 14 * DAY },
  { id: 'g4', owner: YOU, leagueId: 'runclub', period: 'weekly', text: 'Run 3 times', category: 'fitness', startsAt: MONDAY, parentId: 'g3' },
  { id: 'g5a', owner: YOU, leagueId: 'writers27', period: 'annual', text: 'Write a short story collection', category: 'writing', startsAt: MONDAY - 30 * DAY, endsAt: MONDAY },
  { id: 'g5', owner: YOU, leagueId: 'writers27', period: 'annual', text: 'Draft a novel this year', category: 'writing', startsAt: MONDAY, supersedes: 'g5a' },
  { id: 'g6', owner: YOU, leagueId: 'writers27', period: 'weekly', text: 'Write 2,000 words', category: 'writing', startsAt: MONDAY, parentId: 'g5' },
  { id: 'g7', owner: YOU, period: 'weekly', text: 'Call Grandma every Sunday', startsAt: MONDAY - 60 * DAY },
  // Other members' weekly goals
  { id: 'g20', owner: ALEX, leagueId: 'reading', period: 'weekly', text: 'Finish one novel', startsAt: MONDAY },
  { id: 'g21', owner: PRIYA, leagueId: 'reading', period: 'weekly', text: 'Read 30 minutes a day', startsAt: MONDAY },
  { id: 'g22', owner: SAM, leagueId: 'reading', period: 'weekly', text: 'Read 150 pages', startsAt: MONDAY },
  { id: 'g23', owner: JORDAN, leagueId: 'reading', period: 'weekly', text: 'Start an audiobook', startsAt: MONDAY },
  { id: 'g24', owner: LEE, leagueId: 'reading', period: 'weekly', text: 'Read 2 short stories', startsAt: MONDAY },
  { id: 'g30', owner: ALEX, leagueId: 'runclub', period: 'weekly', text: 'Run 3 times', startsAt: MONDAY - 7 * DAY },
  { id: 'g31', owner: PRIYA, leagueId: 'runclub', period: 'weekly', text: 'Train for a 10K', startsAt: MONDAY - 7 * DAY },
  { id: 'g32', owner: SAM, leagueId: 'runclub', period: 'weekly', text: 'Couch to 5K, week 2', startsAt: MONDAY - 7 * DAY },
  { id: 'g33', owner: JORDAN, leagueId: 'runclub', period: 'weekly', text: '8,000 steps a day', startsAt: MONDAY - 7 * DAY },
  { id: 'g40', owner: ALEX, leagueId: 'writers27', period: 'weekly', text: 'Outline chapter 1', startsAt: MONDAY },
  { id: 'g41', owner: LEE, leagueId: 'writers27', period: 'weekly', text: 'Write every morning', startsAt: MONDAY },
];

// ---------- check-ins ----------

export interface MockCheckin {
  id: string;
  author: string;
  leagueId?: string;
  period: 'weekly' | 'monthly' | 'quarterly';
  round?: number;
  goalId: string;
  mood?: 'onTrack' | 'mixed' | 'offTrack';
  text: string;
  links: string[];
  images: string[];
  createdAt: number;
}

let checkinSeq = 100;
export const nextCheckinId = () => `c${++checkinSeq}`;

const weeklyGoalOf = (owner: string, leagueId: string) =>
  goals.find((g) => g.owner === owner && g.leagueId === leagueId && g.period === 'weekly')?.id ?? 'g0';

const sampleTexts = [
  'Three sessions done. Felt good.',
  'Hit it 6 of 7 days. One day off for rain.',
  'Finished what I set out to do, photo attached.',
  'Slow start, strong finish.',
  'Done, and I want to keep the streak going.',
  'Most of it done; life got busy Thursday.',
];

export const checkins: MockCheckin[] = [];
function seedCheckins(leagueId: string, n: number, authors: string[]) {
  const l = leagues.find((x) => x.id === leagueId)!;
  const r = round(l, n);
  authors.forEach((a, i) => {
    checkins.push({
      id: `c-${leagueId}-${n}-${i}`,
      author: a,
      leagueId,
      period: 'weekly',
      round: n,
      goalId: weeklyGoalOf(a, leagueId),
      mood: (['onTrack', 'onTrack', 'mixed', 'offTrack'] as const)[(i + n) % 4],
      text: sampleTexts[(i + n) % sampleTexts.length],
      links: i % 3 === 1 ? ['https://example.com/my-log'] : [],
      images: i % 3 !== 1 ? [`/mock-images/${(i + n) % 4}.svg`] : [],
      createdAt: Date.parse(r.startsAt) + (2 + i) * DAY,
    });
  });
}
// Reading League: rounds 1-2 done by everyone, round 3 by Alex, Priya and Sam so far
seedCheckins('reading', 1, [YOU, ALEX, PRIYA, SAM, JORDAN, LEE]);
seedCheckins('reading', 2, [YOU, ALEX, PRIYA, SAM, JORDAN, LEE]);
seedCheckins('reading', 3, [ALEX, PRIYA, SAM]);
// Run Club: round 1 closed, round 2 in voting, round 3 just started
seedCheckins('runclub', 1, [YOU, ALEX, PRIYA, SAM, JORDAN]);
seedCheckins('runclub', 2, [YOU, ALEX, PRIYA, SAM, JORDAN]);
// 2027 Writers: you already checked in for week 1
seedCheckins('writers27', 1, [YOU, ALEX]);
// Finished league
for (const n of [1, 2, 3, 4]) seedCheckins('novmove', n, [YOU, ALEX, PRIYA, JORDAN, LEE]);

// ---------- ballots (app database in the real API; never a record) ----------

export interface MockBallot {
  leagueId: string;
  round: number;
  voter: string;
  first: string;
  second: string;
  third: string;
}
export const ballots: MockBallot[] = [];
function seedBallots(leagueId: string, n: number, voters: string[]) {
  const entries = checkins.filter((c) => c.leagueId === leagueId && c.round === n);
  voters.forEach((v, i) => {
    const others = entries.filter((c) => c.author !== v);
    if (others.length < 3) return;
    const pick = (k: number) => others[(i + k) % others.length].id;
    ballots.push({ leagueId, round: n, voter: v, first: pick(0), second: pick(1), third: pick(2) });
  });
}
seedBallots('reading', 1, [YOU, ALEX, PRIYA, SAM, JORDAN, LEE]);
seedBallots('reading', 2, [YOU, ALEX, PRIYA]); // voting still open; you already voted
seedBallots('runclub', 1, [YOU, ALEX, PRIYA, SAM, JORDAN]);
seedBallots('runclub', 2, [ALEX, PRIYA]); // voting open; you have not voted
for (const n of [1, 2, 3, 4]) seedBallots('novmove', n, [YOU, ALEX, PRIYA, JORDAN, LEE]);

// ---------- invites (app database in the real API) ----------

export interface MockInvite {
  code: string;
  leagueId: string;
  createdBy: string;
}
export const invites: MockInvite[] = [{ code: 'runclub-sam', leagueId: 'runclub', createdBy: SAM }];
// A ready-made invite for a league you are not in yet, for testing the join flow
leagues.push({
  id: 'sunrise',
  name: 'Sunrise Runners',
  description: 'Own running goals, weekly proof.',
  duration: 'month',
  mode: 'ownGoals',
  visibility: 'inviteOnly',
  startsAt: MONDAY + 7 * DAY,
  admin: SAM,
  members: [SAM, ALEX, PRIYA, JORDAN],
});
invites.push({ code: 'sunrise-sam', leagueId: 'sunrise', createdBy: SAM });

// ---------- awards ----------

export interface MockAward {
  id: string;
  leagueId: string;
  subject: string;
  title: string;
  description?: string;
  awardedAt: number;
}
export const awards: MockAward[] = [
  { id: 'a1', leagueId: 'novmove', subject: YOU, title: 'Best proof photo', awardedAt: MONDAY - 13 * DAY },
  { id: 'a2', leagueId: 'runclub', subject: ALEX, title: 'Most consistent', awardedAt: MONDAY - 7 * DAY },
];
let awardSeq = 100;
export const nextAwardId = () => `a${++awardSeq}`;

// A two-device rehearsal: Brittany hosts an upcoming league, Israa has an
// outstanding check-in and can also open the finished league from Profile.
leagues.push({
  id: 'demo-trail', name: 'Trail Club', description: 'Get outside together next week.',
  duration: 'month', mode: 'ownGoals', visibility: 'inviteOnly',
  startsAt: MONDAY + 7 * DAY, admin: brittany.did, members: [brittany.did, SAM],
}, {
  id: 'demo-books', name: 'The Lunch Break Book Club', description: 'Make time to read at lunch.',
  duration: 'month', mode: 'theme', visibility: 'inviteOnly', theme: theme('reading'),
  sharedGoal: 'Read during three lunch breaks each week', startsAt: MONDAY,
  admin: PRIYA, members: [israa.did, PRIYA, ALEX, LEE],
}, {
  id: 'demo-walks', name: 'The Four-Week Walking Club', description: 'A month of lunchtime walks.',
  duration: 'month', mode: 'theme', visibility: 'inviteOnly', theme: theme('fitness'),
  sharedGoal: 'Walk outside for twenty minutes', startsAt: MONDAY - 42 * DAY,
  admin: carter.did, members: [carter.did, israa.did, PRIYA, ALEX],
});
invites.push({ code: 'demo-trail', leagueId: 'demo-trail', createdBy: brittany.did });

function demoWeeklyGoal(owner: string, leagueId: string, text: string, startsAt: number) {
  goals.push({ id: `${leagueId}-${owner}`, owner, leagueId, period: 'weekly', text, startsAt });
}
for (const reader of [israa, people[PRIYA], people[ALEX], people[LEE]]) {
  demoWeeklyGoal(reader.did, 'demo-books', 'Read 50 pages over lunch', MONDAY);
}
seedCheckins('demo-books', 1, [PRIYA, ALEX]);
for (const entry of checkins.filter(c => c.leagueId === 'demo-books')) {
  entry.createdAt = NOW - 3600000;
  entry.text = 'Finished two chapters on my lunch break.';
}

const walkers = [carter.did, israa.did, PRIYA, ALEX];
for (const walker of walkers) {
  demoWeeklyGoal(walker, 'demo-walks', 'Take three lunchtime walks', MONDAY - 42 * DAY);
}
for (const n of [1, 2, 3, 4]) {
  seedCheckins('demo-walks', n, walkers);
  seedBallots('demo-walks', n, [carter.did, israa.did, PRIYA]);
}
awards.push({
  id: 'demo-walks-award', leagueId: 'demo-walks', subject: carter.did,
  title: 'Four-week streak', description: 'Shared a walk every week of the league.',
  awardedAt: MONDAY - 13 * DAY,
});
