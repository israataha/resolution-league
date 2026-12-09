import { Link } from 'expo-router';
import type { ReactNode } from 'react';
import { useRounds, useStandings } from '@/api/hooks';
import { Avatar } from '@/components/ui/Avatar';
import { roundStatusPill } from '@/lib/format';

export function LeagueOverview({ id, current, children }: { id: string; current: number; children: ReactNode }) {
  const rounds = useRounds(id);
  const standings = useStandings(id);
  const start = Math.max(0, current - 3);
  return <div className="rl-league-columns"><div className="rl-league-main">{children}</div><aside className="rl-rail">
    <section className="rl-panel"><Link href={`/league/${id}/standings`}><h2>Standings</h2></Link>
      {standings.isPending ? <p>Loading standings…</p> : standings.isError ? <p>Standings unavailable.</p> : <>
        <p>{standings.data.throughRound ? `Through week ${standings.data.throughRound}` : 'No rounds closed yet'}</p>
        {standings.data.standings.slice(0, 6).map(row => <div className="rl-standing" key={row.actor.did}><b>{row.rank}</b><Avatar actor={row.actor} size={26} /><span>{row.actor.displayName ?? row.actor.handle}</span><b>{row.points} pts</b></div>)}
      </>}
    </section>
    <section className="rl-panel"><Link href={`/league/${id}/rounds`}><h2>Rounds</h2></Link>
      {rounds.isPending ? <p>Loading rounds…</p> : rounds.isError ? <p>Rounds unavailable.</p> : rounds.data.slice(start, start + 4).map(r => <div key={r.n} className="rl-round"><Link href={r.status === 'upcoming' ? `/league/${id}/rounds` : `/league/${id}/round/${r.n}`}>Week {r.n}</Link><span>{roundStatusPill[r.status].label}</span></div>)}
    </section>
  </aside></div>;
}
