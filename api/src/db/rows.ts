import { readWeeklyProgress } from '../weekly-progress';
// Row shapes (snake_case, as stored) and mappers to and from the contract types.

import type * as C from '../contract';

export const ROUND_COUNT: Record<C.Duration, number> = { month: 4, quarter: 13, annual: 52 };

// ---------- actors ----------

export interface ActorRow {
  did: string;
  handle: string;
  display_name: string | null;
  avatar: string | null;
  description: string | null;
  pronouns: string | null;
  fetched_at: string;
}

export function toActor(r: Pick<ActorRow, 'did' | 'handle' | 'display_name' | 'avatar' | 'description' | 'pronouns'>): C.Actor {
  return {
    did: r.did,
    handle: r.handle,
    ...(r.display_name && { displayName: r.display_name }),
    ...(r.avatar && { avatar: r.avatar }),
    ...(r.description && { description: r.description }),
    ...(r.pronouns && { pronouns: r.pronouns }),
  };
}

/** Columns selected as `${prefix}_handle` etc. by a LEFT JOIN on actors. Falls back to the DID. */
export interface JoinedActor {
  [k: string]: string | number | null | undefined;
}
export function joinedActor(did: string, r: JoinedActor, prefix: string): C.Actor {
  return toActor({
    did,
    handle: (r[`${prefix}_handle`] as string | null) ?? did,
    display_name: (r[`${prefix}_display_name`] as string | null) ?? null,
    avatar: (r[`${prefix}_avatar`] as string | null) ?? null,
    description: (r[`${prefix}_description`] as string | null) ?? null,
    pronouns: (r[`${prefix}_pronouns`] as string | null) ?? null,
  });
}

/** SELECT fragment + JOIN for an actor cache join. Prefix is a trusted constant, never user input. */
export const actorColumns = (alias: string, prefix: string) =>
  `${alias}.handle AS ${prefix}_handle, ${alias}.display_name AS ${prefix}_display_name, ${alias}.avatar AS ${prefix}_avatar, ` +
  `${alias}.description AS ${prefix}_description, ${alias}.pronouns AS ${prefix}_pronouns`;

// ---------- leagues ----------

export interface LeagueRow {
  id: string;
  uri: string;
  name: string;
  description: string;
  icon: string | null;
  duration: C.Duration;
  mode: C.LeagueMode;
  theme_id: string | null;
  theme_name: string | null;
  theme_icon: string | null;
  theme_category: string | null;
  shared_goal: string | null;
  visibility: C.Visibility;
  starts_at: string;
  ends_at: string;
  admin_did: string;
  member_count: number;
  created_at: string;
}

export const toTheme = (r: LeagueRow): C.Theme | undefined =>
  r.theme_id
    ? {
        id: r.theme_id,
        name: r.theme_name ?? r.theme_id,
        ...(r.theme_icon && { icon: r.theme_icon }),
        category: r.theme_category ?? '',
        sharedGoal: r.shared_goal ?? '',
      }
    : undefined;

export const toLeagueRef = (r: Pick<LeagueRow, 'id' | 'name'>): C.LeagueRef => ({ id: r.id, name: r.name });

export function toOpenLeague(r: LeagueRow): C.OpenLeague {
  return {
    id: r.id,
    name: r.name,
    ...(r.icon && { icon: r.icon }),
    duration: r.duration,
    mode: r.mode,
    ...(r.theme_id && { theme: toTheme(r) }),
    memberCount: r.member_count,
    ...(r.shared_goal && { sharedGoal: r.shared_goal }),
    startsAt: r.starts_at,
  };
}

/** Fields shared by LeagueSummary and LeagueDetail; the handler adds `round`, `cta` and the rest. */
export function toLeagueBase(r: LeagueRow) {
  return {
    id: r.id,
    name: r.name,
    ...(r.icon && { icon: r.icon }),
    duration: r.duration,
    mode: r.mode,
    ...(r.theme_id && { theme: toTheme(r) }),
    ...(r.shared_goal && { sharedGoal: r.shared_goal }),
    memberCount: r.member_count,
  };
}

export interface MemberRow {
  league_id: string;
  did: string;
  membership_uri: string;
  invite_code: string | null;
  joined_at: string;
}

// ---------- goals ----------

export interface GoalRow {
  id: string;
  uri: string;
  owner_did: string;
  league_id: string | null;
  period: C.Period;
  text: string;
  category: string | null;
  starts_at: string;
  ends_at: string | null;
  supersedes: string | null;
  parent_id: string | null;
  created_at: string;
}
/** GoalRow plus the joined columns from GOAL_SELECT. */
export interface GoalJoinedRow extends GoalRow {
  league_name: string | null;
  parent_period: C.Period | null;
  parent_text: string | null;
}

export const GOAL_SELECT =
  `SELECT g.*, l.name AS league_name, p.period AS parent_period, p.text AS parent_text FROM goals_index g ` +
  `LEFT JOIN leagues l ON l.id = g.league_id LEFT JOIN goals_index p ON p.id = g.parent_id`;

export function toGoal(r: GoalJoinedRow): C.Goal {
  return {
    id: r.id,
    uri: r.uri,
    period: r.period,
    text: r.text,
    ...(r.category && { category: r.category }),
    private: r.league_id === null,
    ...(r.league_id && { league: { id: r.league_id, name: r.league_name ?? r.league_id } }),
    startsAt: r.starts_at,
    ...(r.ends_at && { endsAt: r.ends_at }),
    isCurrent: r.ends_at === null,
    ...(r.supersedes && { supersedes: r.supersedes }),
    ...(r.parent_id && r.parent_period && { parent: { id: r.parent_id, period: r.parent_period, text: r.parent_text ?? '' } }),
  };
}

// ---------- check-ins ----------

export interface CheckinRow {
  progress_json: string | null;
  id: string;
  uri: string;
  author_did: string;
  period: 'weekly' | 'monthly' | 'quarterly';
  league_id: string | null;
  round: number | null;
  goal_id: string;
  mood: C.Mood | null;
  text: string;
  links: string;
  images: string;
  created_at: string;
}
export interface CheckinJoinedRow extends CheckinRow, JoinedActor {
  goal_text: string | null;
}

export const CHECKIN_SELECT =
  `SELECT c.*, g.text AS goal_text, ${actorColumns('a', 'author')} FROM checkins_index c ` +
  `LEFT JOIN goals_index g ON g.id = c.goal_id LEFT JOIN actors a ON a.did = c.author_did`;

const jsonList = (s: string): string[] => {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export function toCheckin(r: CheckinJoinedRow, viewerDid: string): C.Checkin {
  const progress = readWeeklyProgress(r.progress_json);
  return {
    id: r.id,
    uri: r.uri,
    author: joinedActor(r.author_did, r, 'author'),
    period: r.period,
    ...(r.league_id && { leagueId: r.league_id }),
    ...(r.round !== null && { round: r.round }),
    goal: { id: r.goal_id, text: r.goal_text ?? '' },
    ...(r.mood && { mood: r.mood }),
    text: r.text,
    links: jsonList(r.links),
    images: jsonList(r.images),
    createdAt: r.created_at,
    ...(progress && { progress }),
    isMine: r.author_did === viewerDid,
  };
}

// ---------- awards ----------

export interface AwardRow {
  id: string;
  uri: string;
  league_id: string;
  subject_did: string;
  title: string;
  description: string | null;
  awarded_at: string;
}
export interface AwardJoinedRow extends AwardRow, JoinedActor {
  league_name: string | null;
}

export const AWARD_SELECT =
  `SELECT w.*, l.name AS league_name, ${actorColumns('a', 'subject')} FROM awards_index w ` +
  `LEFT JOIN leagues l ON l.id = w.league_id LEFT JOIN actors a ON a.did = w.subject_did`;

export const toAward = (r: AwardJoinedRow): C.Award => ({
  id: r.id,
  uri: r.uri,
  title: r.title,
  ...(r.description && { description: r.description }),
  subject: joinedActor(r.subject_did, r, 'subject'),
  league: { id: r.league_id, name: r.league_name ?? r.league_id },
  awardedAt: r.awarded_at,
});

// ---------- ballots ----------

export interface BallotRow {
  league_id: string;
  round: number;
  voter_did: string;
  first: string;
  second: string;
  third: string;
  created_at: string;
}
export const toBallot = (r: BallotRow): C.Ballot => ({ first: r.first, second: r.second, third: r.third });
