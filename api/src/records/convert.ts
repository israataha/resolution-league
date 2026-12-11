import { readWeeklyProgress } from '../weekly-progress';
import { readingGoalsByDuration } from '../theme-goals';
import type { Actor, Award, Checkin, CreateAwardRequest, CreateGoalRequest, CreateLeagueRequest, Duration, Goal, LeagueDetail, LeagueRef, Mood, Period, PrivateCheckinFields, WeeklyCheckinFields } from '../contract';
import { leagueIdOf } from './spaces';
import {
  COLLECTIONS,
  type AwardRecord,
  type BlobRef,
  type CheckinRecord,
  type GoalRecord,
  type LeagueRecord,
  type MembershipRecord,
  type SpaceRefString,
  type StoredRecord,
} from './types';

/**
 * Pure converters between the app-facing contract types and the records in Spaces.
 * `to*Record` build what we write. `parse*` validate what we read (other members wrote it, so it is
 * untrusted) and return undefined for anything malformed. `*FromRecord` build contract types.
 * Ids in the contract are rkeys; a league's id is its Space key.
 */

export const ROUNDS: Record<Duration, number> = { month: 4, quarter: 13, annual: 52 };
const WEEK_MS = 7 * 86_400_000;

export const recordUri = (space: SpaceRefString, repo: string, collection: string, rkey: string) => `${space}/${repo}/${collection}/${rkey}`;

/** Split `at:space/<authority>/<type>/<skey>/<repo>/<collection>/<rkey>`. */
export function parseRecordUri(uri: string): { space: SpaceRefString; repo: string; collection: string; rkey: string } | undefined {
  const m = /^(at:space\/[^/]+\/[^/]+\/[^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(uri);
  return m ? { space: m[1]!, repo: m[2]!, collection: m[3]!, rkey: m[4]! } : undefined;
}

export const rkeyOf = (uri: string): string => uri.slice(uri.lastIndexOf('/') + 1);

// ---------- validation helpers ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(v: unknown, set: readonly T[]): v is T => typeof v === 'string' && (set as readonly string[]).includes(v);
const str = (v: unknown): v is string => typeof v === 'string';
const optStr = (v: unknown) => v === undefined || str(v);
const DURATIONS = ['month', 'quarter', 'annual'] as const;
const PERIODS = ['weekly', 'monthly', 'quarterly', 'annual'] as const;
const MOODS = ['onTrack', 'mixed', 'offTrack'] as const;

function isBlob(v: unknown): v is BlobRef {
  return isObj(v) && v.$type === 'blob' && isObj(v.ref) && str(v.ref.$link) && str(v.mimeType) && typeof v.size === 'number';
}

// ---------- league ----------

export function leagueToRecord(req: CreateLeagueRequest, now = new Date()): LeagueRecord {
  return {
    $type: COLLECTIONS.league,
    name: req.name,
    description: req.description,
    ...(req.icon ? { icon: req.icon } : {}),
    duration: req.duration,
    mode: req.mode,
    ...(req.sharedGoal ? { sharedGoal: req.sharedGoal } : {}),
    ...(req.themeId ? { themeId: req.themeId } : {}),
    visibility: req.visibility,
    startsAt: req.startsAt,
    createdAt: now.toISOString(),
  };
}

export function parseLeague(v: unknown): LeagueRecord | undefined {
  if (!isObj(v) || !str(v.name) || !str(v.description) || !oneOf(v.duration, DURATIONS) || !oneOf(v.mode, ['theme', 'ownGoals'] as const)) return;
  if (!oneOf(v.visibility, ['open', 'inviteOnly'] as const) || !str(v.startsAt) || !str(v.createdAt) || !optStr(v.icon) || !optStr(v.themeId) || !optStr(v.sharedGoal)) return;
  return v as unknown as LeagueRecord;
}

/** The league fields a stored record can fill; the rest of LeagueDetail (round, members, me) is computed elsewhere. */
export type LeagueBase = Pick<LeagueDetail, 'id' | 'uri' | 'name' | 'description' | 'icon' | 'duration' | 'mode' | 'visibility' | 'startsAt' | 'endsAt' | 'admin'> & { themeId?: string; sharedGoal?: string };

export function leagueFromRecord(space: SpaceRefString, authorityDid: string, rec: LeagueRecord, admin: Actor): LeagueBase {
  const sharedGoal = rec.sharedGoal ?? (rec.mode === 'theme' && rec.themeId === 'reading' ? readingGoalsByDuration[rec.duration] : undefined);
  return {
    id: leagueIdOf(space),
    uri: recordUri(space, authorityDid, COLLECTIONS.league, 'self'),
    name: rec.name,
    description: rec.description,
    ...(rec.icon ? { icon: rec.icon } : {}),
    duration: rec.duration,
    mode: rec.mode,
    ...(sharedGoal ? { sharedGoal } : {}),
    ...(rec.themeId ? { themeId: rec.themeId } : {}),
    visibility: rec.visibility,
    startsAt: rec.startsAt,
    endsAt: new Date(Date.parse(rec.startsAt) + ROUNDS[rec.duration] * WEEK_MS).toISOString(),
    admin,
  };
}

export function membershipToRecord(o: { role?: 'admin' | 'member'; invitedBy?: string } = {}, now = new Date()): MembershipRecord {
  return { $type: COLLECTIONS.membership, joinedAt: now.toISOString(), role: o.role ?? 'member', ...(o.invitedBy ? { invitedBy: o.invitedBy } : {}) };
}

export function parseMembership(v: unknown): MembershipRecord | undefined {
  if (!isObj(v) || !str(v.joinedAt) || !optStr(v.invitedBy) || !(v.role === undefined || oneOf(v.role, ['admin', 'member'] as const))) return;
  return v as unknown as MembershipRecord;
}

// ---------- goals ----------

export function goalToRecord(
  req: CreateGoalRequest,
  o: { space?: SpaceRefString; supersedes?: string; parent?: string; startsAt?: string } = {},
  now = new Date(),
): GoalRecord {
  return {
    $type: COLLECTIONS.goal,
    period: req.period,
    text: req.text,
    ...(req.category ? { category: req.category } : {}),
    private: req.private,
    ...(!req.private && o.space ? { league: o.space } : {}),
    startsAt: o.startsAt ?? now.toISOString(),
    ...(o.supersedes ? { supersedes: o.supersedes } : {}),
    ...(o.parent ? { parent: o.parent } : {}),
    createdAt: now.toISOString(),
  };
}

export function parseGoal(v: unknown): GoalRecord | undefined {
  if (!isObj(v) || !oneOf(v.period, PERIODS) || !str(v.text) || typeof v.private !== 'boolean' || !str(v.startsAt) || !str(v.createdAt)) return;
  if (!optStr(v.category) || !optStr(v.league) || !optStr(v.endsAt) || !optStr(v.supersedes) || !optStr(v.parent)) return;
  return v as unknown as GoalRecord;
}

/** Ending a goal (a newer one replaces it) is a putRecord of the same record with `endsAt` set. */
export const endGoal = (rec: GoalRecord, at = new Date()): GoalRecord => ({ ...rec, endsAt: at.toISOString() });

export function goalFromRecord(
  stored: StoredRecord<GoalRecord>,
  o: { league?: LeagueRef; parent?: { id: string; period: Period; text: string }; now?: Date } = {},
): Goal {
  const r = stored.value;
  const now = o.now ?? new Date();
  return {
    id: rkeyOf(stored.uri),
    uri: stored.uri,
    period: r.period,
    text: r.text,
    ...(r.category ? { category: r.category } : {}),
    private: r.private,
    ...(o.league && !r.private ? { league: o.league } : {}),
    startsAt: r.startsAt,
    ...(r.endsAt ? { endsAt: r.endsAt } : {}),
    isCurrent: !r.endsAt || Date.parse(r.endsAt) > now.getTime(),
    ...(r.supersedes ? { supersedes: rkeyOf(r.supersedes) } : {}),
    ...(o.parent ? { parent: o.parent } : {}),
  };
}

// ---------- check-ins ----------

export function checkinToRecord(
  fields: WeeklyCheckinFields | PrivateCheckinFields,
  o: { goal: { uri: string; text: string }; space?: SpaceRefString; round?: number; images?: BlobRef[] },
  now = new Date(),
): CheckinRecord {
  const period = 'period' in fields ? fields.period : 'weekly';
  return {
    $type: COLLECTIONS.checkin,
    period,
    ...(period === 'weekly' && o.round && o.space ? { league: o.space } : {}),
    ...(period === 'weekly' && o.round ? { round: o.round } : {}),
    goal: o.goal,
    ...(fields.mood ? { mood: fields.mood } : {}),
    text: fields.text,
    ...(fields.progress ? { progress: fields.progress } : {}),
    ...(fields.links?.length ? { links: fields.links } : {}),
    ...(o.images?.length ? { images: o.images } : {}),
    createdAt: now.toISOString(),
  };
}

export function parseCheckin(v: unknown): CheckinRecord | undefined {
  if (!isObj(v) || !oneOf(v.period, ['weekly', 'monthly', 'quarterly'] as const) || !str(v.text) || !str(v.createdAt) || !optStr(v.league)) return;
  if (!isObj(v.goal) || !str(v.goal.uri) || !str(v.goal.text)) return;
  if (!(v.mood === undefined || oneOf(v.mood, MOODS)) || !(v.round === undefined || Number.isInteger(v.round))) return;
  if (!(v.links === undefined || (Array.isArray(v.links) && v.links.every(str)))) return;
  if (!(v.images === undefined || (Array.isArray(v.images) && v.images.every(isBlob)))) return;
  return v as unknown as CheckinRecord;
}

export function checkinFromRecord(
  stored: StoredRecord<CheckinRecord>,
  o: {
    author: Actor;
    viewerDid: string;
    /** URL the app can load a proof photo from (the API proxies Space blobs). */
    imageUrl: (blob: BlobRef, authorDid: string) => string;
  },
): Checkin {
  const r = stored.value;
  const progress = readWeeklyProgress(r.progress);
  return {
    id: rkeyOf(stored.uri),
    uri: stored.uri,
    author: o.author,
    period: r.period,
    ...(r.league ? { leagueId: leagueIdOf(r.league) } : {}),
    ...(r.round ? { round: r.round } : {}),
    goal: { id: rkeyOf(r.goal.uri), text: r.goal.text },
    ...(r.mood ? { mood: r.mood as Mood } : {}),
    text: r.text,
    ...(progress && { progress }),
    links: r.links ?? [],
    images: (r.images ?? []).map((b) => o.imageUrl(b, o.author.did)),
    createdAt: r.createdAt,
    isMine: o.author.did === o.viewerDid,
  };
}

// ---------- awards ----------

export function awardToRecord(req: CreateAwardRequest, o: { space: SpaceRefString; leagueName?: string }, now = new Date()): AwardRecord {
  return {
    $type: COLLECTIONS.award,
    title: req.title,
    ...(req.description ? { description: req.description } : {}),
    subject: req.subjectDid,
    league: o.space,
    ...(o.leagueName ? { leagueName: o.leagueName } : {}),
    awardedAt: now.toISOString(),
  };
}

export function parseAward(v: unknown): AwardRecord | undefined {
  if (!isObj(v) || !str(v.title) || !str(v.subject) || !str(v.league) || !str(v.awardedAt) || !optStr(v.description) || !optStr(v.leagueName)) return;
  return v as unknown as AwardRecord;
}

export function awardFromRecord(stored: StoredRecord<AwardRecord>, o: { subject: Actor; league: LeagueRef }): Award {
  const r = stored.value;
  return {
    id: rkeyOf(stored.uri),
    uri: stored.uri,
    title: r.title,
    ...(r.description ? { description: r.description } : {}),
    subject: o.subject,
    league: o.league,
    awardedAt: r.awardedAt,
  };
}
