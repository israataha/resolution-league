import type * as C from './contract';
import { getToken } from './session';
import { send, USE_IN_APP_MOCK } from './transport';

/**
 * Set EXPO_PUBLIC_API_URL in .env to use a server. iOS simulator: http://localhost:8787,
 * Android emulator: http://10.0.2.2:8787, phone: your deployed *.workers.dev URL.
 * Leave it unset to run the mock API inside the app (see transport.ts).
 */
export { API_URL } from './transport';

/** A photo picked on the device, ready to upload. */
export interface LocalImage {
  file?: File;
  uri: string;
  name: string;
  type: string;
}

/** Weekly check-in: the contract's fields plus proof photos. */
export type WeeklyCheckinInput = C.WeeklyCheckinFields & { images: LocalImage[] };

function checkinBody(input: WeeklyCheckinInput): FormData | (C.WeeklyCheckinFields & { mockImageCount: number }) {
  const { images, ...fields } = input;
  // The offline mock represents selected files with sample images; keep their count in its JSON request.
  if (USE_IN_APP_MOCK) return { ...fields, mockImageCount: images.length };
  const form = new FormData();
  form.append('goalId', fields.goalId);
  form.append('mood', fields.mood);
  form.append('text', fields.text);
  if (fields.progress) form.append('progress', JSON.stringify(fields.progress));
  for (const link of fields.links ?? []) form.append('links', link);
  // React Native's FormData takes { uri, name, type } for files.
  for (const img of images) {
    if (img.file) form.append('images', img.file, img.name);
    else form.append('images', img as unknown as Blob);
  }
  return form;
}

export class ApiRequestError extends Error {
  constructor(public status: number, public body: C.ApiError) {
    super(body.message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, opts: { auth?: boolean; token?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.auth !== false) {
    const token = opts.token ?? await getToken();
    if (token) headers.authorization = `Bearer ${token}`;
  }
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body; // multipart: let fetch set the boundary
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await send(path, { method, headers, body: payload });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => ({ error: 'server_error', message: res.statusText }));
  if (!res.ok) throw new ApiRequestError(res.status, json as C.ApiError);
  return json as T;
}

const q = (params: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return s ? `?${s}` : '';
};

/** One typed function per route in contract.ts. */
export const api = {
  searchGroups: (q: string) => request<C.PublicGroup[]>('GET', '/groups/search?q=' + encodeURIComponent(q)),
  upcomingGroupLeagues: () => request<C.UpcomingGroupLeaguesResponse>('GET', '/me/groups/upcoming-leagues'),
  publicGroup: (did: string) => request<C.PublicGroupDetail>('GET', '/groups/' + encodeURIComponent(did)),
  // auth
  login: (b: C.LoginRequest) => request<C.LoginResponse>('POST', '/auth/login', b, { auth: false }),
  logout: () => request<void>('POST', '/auth/logout'),
  me: (token?: string) => request<C.MeResponse>('GET', '/me', undefined, { token }),

  // leagues
  myLeagues: () => request<C.ListMyLeaguesResponse>('GET', '/leagues'),
  openLeagues: (p: { q?: string; duration?: C.Duration } = {}) =>
    request<C.ListOpenLeaguesResponse>('GET', `/leagues/open${q(p)}`),
  league: (id: string) => request<C.LeagueDetail>('GET', `/leagues/${id}`),
  join: (id: string) => request<C.JoinResponse>('POST', `/leagues/${id}/join`),
  setLeagueTarget: (id: string, sharedGoal: string) => request<void>('PATCH', `/leagues/${encodeURIComponent(id)}`, { sharedGoal }),
  renameLeague: (id: string, name: string) => request<void>('PATCH', `/leagues/${encodeURIComponent(id)}`, { name }),
  deleteLeague: (id: string) => request<void>('DELETE', `/leagues/${encodeURIComponent(id)}`),
  createLeague: (b: C.CreateLeagueRequest) => request<C.CreateLeagueResponse>('POST', '/leagues', b),
  themes: () => request<C.ListThemesResponse>('GET', '/themes'),

  // invites
  createInvite: (leagueId: string) => request<C.CreateInviteResponse>('POST', `/leagues/${leagueId}/invites`),
  invite: (code: string) => request<C.InvitePreview>('GET', `/invites/${code}`, undefined, { auth: false }),
  joinByInvite: (code: string) => request<C.JoinResponse>('POST', `/invites/${code}/join`),

  // rounds
  rounds: (leagueId: string) => request<C.ListRoundsResponse>('GET', `/leagues/${leagueId}/rounds`),
  round: (leagueId: string, n: number) => request<C.RoundDetail>('GET', `/leagues/${leagueId}/rounds/${n}`),
  setRoundSchedule: (leagueId: string, n: number, b: C.SetRoundScheduleRequest) =>
    request<C.SetRoundScheduleResponse>('PUT', `/leagues/${leagueId}/rounds/${n}/schedule`, b),
  /** Sent as multipart: goalId, mood, text, links (repeatable), images (repeatable files). */
  checkin: (leagueId: string, n: number, input: WeeklyCheckinInput) =>
    request<C.Checkin>('POST', `/leagues/${leagueId}/rounds/${n}/checkin`, checkinBody(input)),
  vote: (leagueId: string, n: number, b: C.VoteRequest) => request<void>('POST', `/leagues/${leagueId}/rounds/${n}/vote`, b),
  standings: (leagueId: string) => request<C.StandingsResponse>('GET', `/leagues/${leagueId}/standings`),

  // goals and private check-ins
  myGoals: (period?: C.Period) => request<C.GoalsViewResponse>('GET', `/me/goals${q({ period })}`),
  createGoal: (b: C.CreateGoalRequest) => request<C.CreateGoalResponse>('POST', '/me/goals', b),
  goal: (id: string) => request<C.GoalDetailResponse>('GET', `/goals/${id}`),
  privateCheckin: (form: FormData) => request<C.Checkin>('POST', '/me/checkins', form),

  // awards and profiles
  createAward: (leagueId: string, b: C.CreateAwardRequest) =>
    request<C.CreateAwardResponse>('POST', `/leagues/${leagueId}/awards`, b),
  profile: (did: string) => request<C.ProfileResponse>('GET', `/profiles/${encodeURIComponent(did)}`),
};
