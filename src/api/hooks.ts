import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, type WeeklyCheckinInput } from './client';
import type * as C from './contract';

// One hook per screen's data. Writes refresh everything afterwards: a check-in or a
// vote changes Home, the league, rounds, goals and standings all at once.

export const useMyLeagues = (enabled = true) => useQuery({ enabled, queryKey: ['leagues'], queryFn: api.myLeagues });

export const usePublicGroups = (q: string, enabled: boolean) =>
  useQuery({ queryKey: ['public-groups', q], queryFn: () => api.searchGroups(q), enabled });

export const useUpcomingGroupLeagues = () =>
  useQuery({ queryKey: ['upcoming-group-leagues'], queryFn: api.upcomingGroupLeagues });

export const usePublicGroup = (did: string) =>
  useQuery({ queryKey: ['public-group', did], queryFn: () => api.publicGroup(did), enabled: !!did });

export const useOpenLeagues = (p: { q?: string; duration?: C.Duration }) =>
  useQuery({ queryKey: ['leagues', 'open', p], queryFn: () => api.openLeagues(p), placeholderData: (prev) => prev });

export const useLeague = (id: string) =>
  useQuery({ queryKey: ['league', id], queryFn: () => api.league(id), enabled: !!id });

export const useRounds = (id: string) => useQuery({ queryKey: ['league', id, 'rounds'], queryFn: () => api.rounds(id) });

export const useRound = (id: string, n: number) =>
  useQuery({ queryKey: ['league', id, 'round', n], queryFn: () => api.round(id, n) });

export const useStandings = (id: string) =>
  useQuery({ queryKey: ['league', id, 'standings'], queryFn: () => api.standings(id) });

export const useMyGoals = (period: C.Period, enabled = true) =>
  useQuery({ queryKey: ['goals', period], queryFn: () => api.myGoals(period), enabled, placeholderData: (prev) => prev });

export const useProfile = (did: string | undefined) =>
  useQuery({ queryKey: ['profile', did], queryFn: () => api.profile(did!), enabled: !!did });

export const useInvite = (code: string) => useQuery({ queryKey: ['invite', code], queryFn: () => api.invite(code) });

function useWrite<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries() });
}

export const useThemes = (enabled: boolean) => useQuery({ queryKey: ['themes'], queryFn: api.themes, enabled });
export const useSetLeagueTarget = () => useWrite(({ id, sharedGoal }: { id: string; sharedGoal: string }) => api.setLeagueTarget(id, sharedGoal));
export const useRenameLeague = () => useWrite(({ id, name }: { id: string; name: string }) => api.renameLeague(id, name));

export function useDeleteLeague() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteLeague,
    onSuccess: (_, id) => {
      qc.removeQueries({ queryKey: ['league', id] });
      void qc.invalidateQueries();
    },
  });
}
export const useCreateLeague = () => useWrite(api.createLeague);
export const useJoin = () => useWrite((id: string) => api.join(id));
export const useJoinByInvite = () => useWrite((code: string) => api.joinByInvite(code));
export const useCheckin = () =>
  useWrite((a: { leagueId: string; n: number; input: WeeklyCheckinInput }) => api.checkin(a.leagueId, a.n, a.input));
export const useVote = () =>
  useWrite((a: { leagueId: string; n: number; ballot: C.Ballot }) => api.vote(a.leagueId, a.n, a.ballot));
export const useCreateGoal = () => useWrite((b: C.CreateGoalRequest) => api.createGoal(b));
export const useCreateAward = () =>
  useWrite((a: { leagueId: string; input: C.CreateAwardRequest }) => api.createAward(a.leagueId, a.input));
