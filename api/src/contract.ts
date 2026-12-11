/**
 * Resolution League API contract.
 *
 * This file is shared by the Expo app and the API. Every request and response
 * shape lives here. If a screen needs a field, add it here first, then to the
 * mock in src/mock/, then to the real implementation.
 *
 * Conventions
 * - JSON over HTTPS. Dates are ISO 8601 strings in UTC; the app formats them
 *   in the viewer's time zone.
 * - A league's atproto Space belongs to the person who created the league.
 * - Every route except /auth/* and GET /invites/:code needs
 *   `Authorization: Bearer <sessionToken>`.
 * - IDs are short opaque strings made by the API. `uri` fields are the
 *   atproto record URIs behind them, for debugging and links only.
 * - Errors: non-2xx status with an ApiError body.
 */

// ---------- shared ----------

export type Period = 'weekly' | 'monthly' | 'quarterly' | 'annual';
export type Duration = 'month' | 'quarter' | 'annual';
export type LeagueMode = 'theme' | 'ownGoals';
export type Visibility = 'open' | 'inviteOnly';
export type RoundStatus = 'upcoming' | 'checkin' | 'voting' | 'closed';
/** What the person should do next in a league. */
export type Cta = 'checkin' | 'vote' | 'done';
/** "How did it go this week?" on the check-in screen. */
export type Mood = 'onTrack' | 'mixed' | 'offTrack';

export interface ApiError {
  error:
    | 'unauthorized'
    | 'forbidden'
    | 'not_found'
    | 'invalid_request'
    | 'conflict' // e.g. already checked in, already voted, already a member
    | 'round_closed'
    | 'server_error';
  message: string;
}

export interface Actor {
  did: string;
  handle: string;
  displayName?: string;
  avatar?: string; // image URL
  /** Bio from their Bluesky profile. */
  description?: string;
  /** e.g. "she/her", from their Bluesky profile. */
  pronouns?: string;
}

export interface PublicGroup {
  did: string;
  handle: string;
  displayName?: string;
  avatar?: string;
  url: string;
}

export interface LeagueRef {
  id: string;
  name: string;
}

export interface Theme {
  id: string; // e.g. "reading"
  name: string; // e.g. "Reading"
  icon?: string;
  category: string;
  sharedGoals?: Record<Duration, string>;
  sharedGoal: string; // e.g. "Read 4 books this quarter"
}

/**
 * One weekly round. Rounds are computed from the league's startsAt and duration:
 * round n covers the week starting startsAt + (n - 1) weeks.
 *
 * The league admin picks when check-ins and votes are due for each round
 * (PUT /leagues/:id/rounds/:n/schedule), so the times can differ week to week.
 * Until the admin sets them, a round uses the defaults: check-ins due Sunday
 * 9pm UTC, voting open until the following Wednesday 9pm UTC. Voting always
 * opens the moment check-ins close, and the chosen times apply to that whole round.
 */
export interface RoundInfo {
  n: number; // 1-based
  of: number; // total rounds in the league
  status: RoundStatus;
  startsAt: string;
  checkinDueAt: string;
  votingOpensAt: string;
  votingClosesAt: string;
  /** True once the admin has chosen times for this round (false = defaults). */
  customSchedule: boolean;
}

// ---------- auth ----------

/** POST /auth/login */
export interface LoginRequest {
  handle: string; // e.g. "alice.bsky.social"
  /** Deep link the API redirects to after OAuth, e.g. "resolutionleague://auth" */
  redirectUri: string;
}
export interface LoginResponse {
  /** Open this in a browser / AuthSession. */
  authorizeUrl: string;
}
/**
 * GET /auth/callback (called by the OAuth server, not the app).
 * Redirects to `${redirectUri}?token=<sessionToken>` on success,
 * or `${redirectUri}?error=<code>` on failure.
 * On a person's first sign-in the API also creates their private Space.
 */

/** GET /me */
export type MeResponse = Actor;

/** POST /auth/logout -> 204 */

// ---------- leagues ----------

/** GET /leagues  (Home: every league you're in) */
export interface LeagueSummary {
  id: string;
  name: string;
  icon?: string;
  duration: Duration;
  mode: LeagueMode;
  theme?: Theme;
  /** Theme leagues only: the goal everyone shares. */
  sharedGoal?: string;
  memberCount: number;
  round: RoundInfo;
  cta: Cta;
}
export type ListMyLeaguesResponse = LeagueSummary[];

/** GET /leagues/open?q=&duration=  (Find leagues; only open leagues) */
export interface OpenLeague {
  id: string;
  name: string;
  icon?: string;
  duration: Duration;
  mode: LeagueMode;
  theme?: Theme;
  sharedGoal?: string;
  memberCount: number;
  startsAt: string;
}
export type ListOpenLeaguesResponse = OpenLeague[];

export interface PublicGroupDetail {
  group: PublicGroup;
  upcomingLeagues: (OpenLeague & { joined: boolean })[];
}

export interface UpcomingGroupLeaguesResponse {
  configured: boolean;
  groups: { did: string; name: string; leagues: OpenLeague[] }[];
}

/** GET /leagues/:id  (League page) */
export interface LeagueMember {
  actor: Actor;
  /** Their current weekly goal in this league, if set. */
  weeklyGoal?: { id: string; text: string };
  /** Checked in for the current round. */
  submitted: boolean;
  /** ISO timestamp the member joined the league. */
  joinedAt?: string;
  role?: 'admin' | 'member';
}
export interface LeagueDetail {
  id: string;
  uri: string;
  name: string;
  description: string;
  icon?: string;
  duration: Duration;
  mode: LeagueMode;
  theme?: Theme;
  sharedGoal?: string;
  visibility: Visibility;
  startsAt: string;
  endsAt: string;
  admin: Actor;
  isAdmin: boolean;
  round: RoundInfo;
  me: {
    leagueGoal?: Goal; // member's goal matching this league's duration
    weeklyGoal?: Goal;
    cta: Cta;
  };
  members: LeagueMember[];
  submittedCount: number;
}

/** POST /leagues/:id/join  (open leagues only) */
export interface JoinResponse {
  leagueId: string;
  membershipUri: string;
}

/** POST /leagues  (stretch: create a league) */
export interface CreateLeagueRequest {
  /** An existing group to list this open league under. */
  groupDid?: string;
  name: string;
  description: string;
  icon?: string;
  duration: Duration;
  /** Optional custom deadlines, one pair per round in order. */
  roundSchedules?: SetRoundScheduleRequest[];
  startsAt: string;
  mode: LeagueMode;
  sharedGoal?: string;
  themeId?: string; // required when mode = "theme"
  visibility: Visibility;
}
export interface UpdateLeagueRequest {
  name?: string;
  sharedGoal?: string;
}
export interface CreateLeagueResponse {
  id: string;
  inviteUrl: string;
}

/** GET /themes  (stretch: preset themes) */
export type ListThemesResponse = Theme[];

// ---------- invites ----------

/** POST /leagues/:id/invites  (any member) */
export interface CreateInviteResponse {
  code: string;
  url: string; // e.g. "https://resolutionleague.com/i/abc123" (deep links into the app)
}

/** GET /invites/:code  (no auth needed: shown before sign-in) */
export interface InvitePreview {
  code: string;
  invitedBy: Actor;
  league: {
    id: string;
    name: string;
    icon?: string;
    duration: Duration;
    mode: LeagueMode;
    theme?: Theme;
    sharedGoal?: string;
    visibility: Visibility;
    startsAt: string;
    roundCount: number;
    memberCount: number;
    /** A few members for the avatar row. */
    members: Actor[];
  };
}

/** POST /invites/:code/join  (works for invite-only leagues too) -> JoinResponse */

// ---------- goals ----------

export interface Goal {
  id: string;
  /** Record URI: in the league's Space, or the person's private Space for private goals. */
  uri?: string;
  period: Period;
  text: string;
  category?: string; // reading, writing, fitness, ...
  private: boolean;
  league?: LeagueRef; // unset for private goals
  startsAt: string;
  endsAt?: string; // unset while current
  isCurrent: boolean;
  /** The goal this one replaced (same period). */
  supersedes?: string;
  /** The goal one level up: weekly -> monthly -> quarterly -> annual. */
  parent?: { id: string; period: Period; text: string };
}

/** GET /me/goals?period=weekly|monthly|quarterly|annual  (Goals tab; default weekly) */
export interface GoalsViewItem {
  goal: Goal;
  league: LeagueRef & { round: { n: number; of: number } };
  checkedIn: boolean;
  /** Present when a weekly check-in is due and not done yet. */
  cta?: {
    type: 'weeklyCheckin';
    leagueId: string;
    round: number;
    dueAt: string;
  };
}
export interface GoalsViewResponse {
  period: Period;
  range: { start: string; end: string };
  goals: GoalsViewItem[];
  private: Goal[];
}

/** POST /me/goals  (add or change a goal; a current goal of the same period+league is ended) */
export interface CreateGoalRequest {
  period: Period;
  text: string;
  category?: string;
  leagueId?: string; // omit for a private goal
  parentId?: string;
  private: boolean;
}
export type CreateGoalResponse = Goal;

/** GET /goals/:id  (goal history: the goal, what it replaced, and its check-ins) */
export interface GoalDetailResponse {
  goal: Goal;
  history: Goal[]; // earlier versions via supersedes, newest first
  checkins: Checkin[];
}

// ---------- check-ins ----------

export type WeeklyProgress =
  | { mode: 'once'; completed: boolean }
  | { mode: 'days'; weekEnding: string; completedDays: number[]; targetDays: number };

export interface Checkin {
  progress?: WeeklyProgress;
  id: string;
  uri: string;
  author: Actor;
  period: Exclude<Period, 'annual'>;
  leagueId?: string; // unset for private monthly/quarterly check-ins
  round?: number; // weekly only
  goal: { id: string; text: string };
  mood?: Mood;
  text: string;
  links: string[];
  /**
   * Absolute URLs of the API's photo proxy: GET /blobs/:checkinId/:n.
   * Photos live in atproto Spaces, which clients cannot read directly, so
   * the API fetches them with the caller's membership and streams them back
   * (requires the normal Bearer session).
   */
  images: string[];
  createdAt: string;
  isMine: boolean;
}

/**
 * POST /leagues/:id/rounds/:n/checkin  (weekly check-in)
 * multipart/form-data: goalId, mood, text, links (repeatable), images (repeatable files)
 * -> Checkin
 */
export interface WeeklyCheckinFields {
  progress?: WeeklyProgress;
  goalId: string;
  mood: Mood;
  text: string;
  links?: string[];
}

/**
 * POST /me/checkins  (weekly, monthly or quarterly; private, never voted on)
 * multipart/form-data: period, goalId, text, links, images
 * -> Checkin
 */
export interface PrivateCheckinFields {
  progress?: WeeklyProgress;
  period: 'weekly' | 'monthly' | 'quarterly';
  goalId: string;
  mood?: Mood;
  text: string;
  links?: string[];
}

// ---------- rounds and voting ----------

/** GET /leagues/:id/rounds  (Rounds overview) */
export interface RoundSummary {
  n: number;
  theme?: string;
  status: RoundStatus;
  startsAt: string;
  checkinDueAt: string;
  votingClosesAt: string;
  checkinCount: number;
  winner?: Actor; // closed rounds only; with a tie, the person who checked in first
  /** Everyone tied for first, closed rounds only. `winner` is the first of these. */
  winners?: Actor[];
}
export type ListRoundsResponse = RoundSummary[];

export interface Ballot {
  first: string; // check-in ids
  second: string;
  third: string;
}

export interface RoundResult {
  checkinId: string;
  author: Actor;
  points: number;
  place: number;
}

/**
 * GET /leagues/:id/rounds/:n  (Round detail, and the Vote screen's entries)
 * While voting is open, `results` is absent and other people's ballots stay hidden.
 * The Vote screen shows `checkins` where isMine = false.
 */
export interface RoundDetail {
  league: LeagueRef;
  n: number;
  of: number;
  status: RoundStatus;
  startsAt: string;
  checkinDueAt: string;
  votingOpensAt: string;
  votingClosesAt: string;
  checkins: Checkin[];
  ballotCount: number;
  myVote?: Ballot;
  results?: RoundResult[]; // closed rounds only, best first
}

/**
 * PUT /leagues/:id/rounds/:n/schedule  (league admin only) -> RoundInfo
 *
 * Rules (400 invalid_request if broken, 409 round_closed if the round is over):
 * - checkinDueAt is after the round's startsAt and no later than startsAt + 7 days.
 * - votingClosesAt is after checkinDueAt and no later than checkinDueAt + 7 days.
 * - Once check-ins have closed, checkinDueAt can no longer change; while voting is
 *   open, votingClosesAt can still be moved (it must stay in the future).
 */
export interface SetRoundScheduleRequest {
  checkinDueAt: string;
  votingClosesAt: string;
}
export type SetRoundScheduleResponse = RoundInfo;

/** POST /leagues/:id/rounds/:n/vote  body: Ballot -> 204 */
export type VoteRequest = Ballot;

/** GET /leagues/:id/standings */
export interface StandingsResponse {
  league: LeagueRef;
  throughRound: number; // last closed round counted
  scoring: { first: 3; second: 2; third: 1 };
  standings: {
    actor: Actor;
    points: number;
    rank: number;
    roundWins: number;
  }[];
}

// ---------- awards and profiles ----------

export interface Award {
  id: string;
  uri: string;
  title: string; // e.g. "Most consistent"
  description?: string;
  subject: Actor;
  league: LeagueRef;
  awardedAt: string;
}

/**
 * POST /leagues/:id/awards  (league admin only)
 * The award lives in the league's Space and is also copied to the winner's own
 * private Space (not their public repo), so their profile can show it.
 */
export interface CreateAwardRequest {
  subjectDid: string;
  title: string;
  description?: string;
}
export type CreateAwardResponse = Award;

/** GET /profiles/:did  (Profile tab uses your own did from GET /me) */
export interface ProfileResponse {
  actor: Actor;
  leagues: {
    id: string;
    name: string;
    icon?: string;
    status: 'active' | 'finished';
    round?: { n: number; of: number }; // active leagues
    finalRank?: number; // finished leagues
  }[];
  awards: Award[];
}

// ---------- route list ----------

/** Every route, for reference and for building a typed client. */
export const routes = {
  login: 'POST /auth/login',
  callback: 'GET /auth/callback',
  logout: 'POST /auth/logout',
  me: 'GET /me',
  myLeagues: 'GET /leagues',
  openLeagues: 'GET /leagues/open',
  createLeague: 'POST /leagues',
  league: 'GET /leagues/:id',
  join: 'POST /leagues/:id/join',
  createInvite: 'POST /leagues/:id/invites',
  invite: 'GET /invites/:code',
  joinByInvite: 'POST /invites/:code/join',
  themes: 'GET /themes',
  rounds: 'GET /leagues/:id/rounds',
  round: 'GET /leagues/:id/rounds/:n',
  setRoundSchedule: 'PUT /leagues/:id/rounds/:n/schedule',
  checkin: 'POST /leagues/:id/rounds/:n/checkin',
  vote: 'POST /leagues/:id/rounds/:n/vote',
  standings: 'GET /leagues/:id/standings',
  myGoals: 'GET /me/goals',
  createGoal: 'POST /me/goals',
  goal: 'GET /goals/:id',
  privateCheckin: 'POST /me/checkins',
  createAward: 'POST /leagues/:id/awards',
  profile: 'GET /profiles/:did',
} as const;
