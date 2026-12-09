import type { AppDeps } from '../app';
import type * as C from '../contract';
import * as D from '../db';
import * as R from '../rounds';
import { cachedActors, fail, iso, memberLeague, results, roundNumber, routeApp, standings } from './common';
import { roundData } from '../db/round-data';

/** Ballots stay in D1, never in public Space records. */
export function roundsRoutes(deps: AppDeps) {
  const app = routeApp();
  app.get('/leagues/:id/rounds', async c => {
    const did = c.get('did');
    const l = await memberLeague(deps, c.req.param('id'), did);
    const data = await roundData(deps.db, l, deps.now());
    const scored = data.rounds.map(r => ({ round: r, winners: R.roundWinners(data.score(r)) }));
    const actors = await cachedActors(deps, scored.flatMap(r => r.winners.map(w => w.authorDid)));
    const summaries: C.RoundSummary[] = scored.map(({ round: r, winners }) => ({
      n: r.n, status: r.status, startsAt: r.startsAt, checkinDueAt: r.checkinDueAt,
      votingClosesAt: r.votingClosesAt, checkinCount: data.byRound.get(r.n)?.length ?? 0,
      ...(l.theme_name ? { theme: l.theme_name } : {}),
      ...(winners.length ? { winners: winners.map(w => actors.get(w.authorDid)!), winner: actors.get(winners[0].authorDid)! } : {}),
    }));
    return c.json<C.ListRoundsResponse>(summaries);
  });
  app.get('/leagues/:id/rounds/:n', async c => {
    const did = c.get('did');
    const l = await memberLeague(deps, c.req.param('id'), did);
    const n = roundNumber(l, c.req.param('n'));
    const r = D.roundInfo(l, n, await D.getSchedule(deps.db, l.id, n), deps.now());
    const [checkins, ballotCount, mine] = await Promise.all([
      D.listRoundCheckins(deps.db, l.id, n, did), D.countBallots(deps.db, l.id, n), D.getMyBallot(deps.db, l.id, n, did),
    ]);
    const detail: C.RoundDetail = {
      league: D.toLeagueRef(l), n, of: r.of, status: r.status, startsAt: r.startsAt,
      checkinDueAt: r.checkinDueAt, votingOpensAt: r.votingOpensAt, votingClosesAt: r.votingClosesAt,
      checkins, ballotCount, ...(mine ? { myVote: mine } : {}),
    };
    if (r.status === 'closed') {
      const scored = await results(deps, l, n, did);
      const actors = await cachedActors(deps, scored.map(row => row.authorDid));
      detail.results = scored.map(row => ({ checkinId: row.checkinId, author: actors.get(row.authorDid)!, points: row.points, place: row.place }));
    }
    return c.json<C.RoundDetail>(detail);
  });
  app.post('/leagues/:id/rounds/:n/vote', async c => {
    const did = c.get('did');
    const l = await memberLeague(deps, c.req.param('id'), did);
    const n = roundNumber(l, c.req.param('n'));
    const info = D.roundInfo(l, n, await D.getSchedule(deps.db, l.id, n), deps.now());
    const [checkins, mine] = await Promise.all([
      D.listRoundCheckins(deps.db, l.id, n, did), D.getMyBallot(deps.db, l.id, n, did),
    ]);
    const ballot = R.validateBallot({
      body: await c.req.json().catch(() => null), voter: did, status: info.status,
      checkins: checkins.map(entry => ({ id: entry.id, author: entry.author.did })), alreadyVoted: mine !== null,
    });
    if (!ballot.ok) fail(ballot.code === 'invalid_request' ? 400 : 409, ballot.code, ballot.message);
    await D.castBallot(deps.db, { leagueId: l.id, round: n, voterDid: did,
      ballot: { first: ballot.first, second: ballot.second, third: ballot.third }, now: iso(deps) });
    return c.body(null, 204);
  });
  app.get('/leagues/:id/standings', async c => {
    const did = c.get('did');
    const l = await memberLeague(deps, c.req.param('id'), did);
    return c.json<C.StandingsResponse>(await standings(deps, l, did));
  });
  return app;
}
