import type { Duration, LeagueMode, Mood, Period, Visibility } from '../contract';

/** Space type of a league, and the record collections inside it. Lexicons are in api/lexicons. */
export const LEAGUE_SPACE_TYPE = 'com.resolutionleague.league';
export const COLLECTIONS = {
  league: 'com.resolutionleague.leagueInfo',
  membership: 'com.resolutionleague.membership',
  goal: 'com.resolutionleague.goal',
  checkin: 'com.resolutionleague.checkin',
  award: 'com.resolutionleague.award',
} as const;
/** The leagueInfo and membership records have a fixed key. */
export const SELF_RKEY = 'self';

/** `at:space/<authority>/<type>/<skey>` */
export type SpaceRefString = string;

/** A blob reference as stored in a record. */
export interface BlobRef {
  $type: 'blob';
  ref: { $link: string };
  mimeType: string;
  size: number;
}

export interface LeagueRecord {
  $type: typeof COLLECTIONS.league;
  name: string;
  description: string;
  icon?: string;
  duration: Duration;
  mode: LeagueMode;
  themeId?: string;
  sharedGoal?: string;
  visibility: Visibility;
  startsAt: string;
  createdAt: string;
}

export interface MembershipRecord {
  $type: typeof COLLECTIONS.membership;
  joinedAt: string;
  role?: 'admin' | 'member';
  invitedBy?: string;
}

export interface GoalRecord {
  $type: typeof COLLECTIONS.goal;
  period: Period;
  text: string;
  category?: string;
  private: boolean;
  league?: SpaceRefString;
  startsAt: string;
  endsAt?: string;
  supersedes?: string;
  parent?: string;
  createdAt: string;
}

export interface CheckinRecord {
  progress?: import('../contract').WeeklyProgress;
  $type: typeof COLLECTIONS.checkin;
  period: 'weekly' | 'monthly' | 'quarterly';
  league?: SpaceRefString;
  round?: number;
  goal: { uri: string; text: string };
  mood?: Mood;
  text: string;
  links?: string[];
  images?: BlobRef[];
  createdAt: string;
}

export interface AwardRecord {
  $type: typeof COLLECTIONS.award;
  title: string;
  description?: string;
  subject: string;
  league: SpaceRefString;
  leagueName?: string;
  awardedAt: string;
}

/** A record as the PDS returns it, with its place in the Space. */
export interface StoredRecord<T = Record<string, unknown>> {
  uri: string;
  cid: string;
  value: T;
}

export interface MemberAccess {
  did: string;
  read: boolean;
  write: boolean;
}
