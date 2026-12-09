import { TID } from '@atproto/common-web';
import { isValidDid } from '@atproto/syntax';
import awardSchema from '../../lexicons/com/resolutionleague/award.json';
import type { AppDeps } from '../app';
import type * as C from '../contract';
import * as D from '../db';
import * as R from '../rounds';
import * as S from '../records';
import { actor, admin, fail, iso, memberLeague, object, fitsRecordText, recordText, personalSpace, routeApp, standings, text } from './common';

export function awardsRoutes(deps: AppDeps) {
  const app = routeApp();
  app.post('/leagues/:id/awards', async c => {
    const did = c.get('did');
    const l = await memberLeague(deps, c.req.param('id'), did);
    admin(l, did);
    const body = object(await c.req.json().catch(() => null));
    const fields = awardSchema.defs.main.record.properties;
    const req: C.CreateAwardRequest = {
      subjectDid: text(body.subjectDid, 'subjectDid', 2048), title: recordText(body.title, 'title', fields.title),
      description: body.description === undefined ? undefined : recordText(body.description, 'description', fields.description),
    };
    if (!isValidDid(req.subjectDid)) fail(400, 'invalid_request', 'subjectDid must be a DID.');
    if (!fitsRecordText(l.name, fields.leagueName) || !fitsRecordText(l.uri, fields.league)) {
      fail(409, 'conflict', 'The stored league name or Space reference exceeds the award record limit.');
    }
    if (!await D.getMember(deps.db, l.id, req.subjectDid)) fail(400, 'invalid_request', 'The award recipient must be a league member.');
    const [pds, recipient, subject] = await Promise.all([
      deps.atproto.restore(did), deps.atproto.restore(req.subjectDid), actor(deps, req.subjectDid),
    ]);
    await deps.spaces.ensure(req.subjectDid);
    const id = D.randomCode(20), rkey = TID.nextStr();
    const record = S.awardToRecord(req, { space: l.uri, leagueName: l.name }, new Date(deps.now()));
    const primary = { space: l.uri, repo: did, collection: S.COLLECTIONS.award, rkey };
    const copy = { space: personalSpace(req.subjectDid), repo: req.subjectDid, collection: S.COLLECTIONS.award, rkey };
    let uri = S.recordUri(primary.space, primary.repo, primary.collection, rkey);
    let primaryAttempted = false;
    let copyAttempted = false;
    try {
      primaryAttempted = true;
      const stored = await S.createRecord(pds, { ...primary, record });
      uri = stored.uri;
      copyAttempted = true;
      await S.createRecord(recipient, { ...copy, record });
      await D.putAward(deps.db, { id, uri, leagueId: l.id, subjectDid: req.subjectDid,
        title: req.title, description: req.description, awardedAt: iso(deps) });
    } catch (err) {
      // A positive already-exists response is different from an ambiguous lost
      // response: never delete a record that this request did not create.
      if (err instanceof S.RecordAlreadyExistsError) {
        if (copyAttempted) copyAttempted = false;
        else primaryAttempted = false;
      }
      let indexed: C.Award | null | undefined;
      try { indexed = await D.getAward(deps.db, id); }
      catch (e) { console.error('award compensation could not verify index', e); }
      // The D1 insert may have committed before its response was lost. Recover
      // that successful award and preserve both Space records.
      if (indexed?.uri === uri) return c.json<C.CreateAwardResponse>(indexed, 201);
      // Unknown D1 state must never trigger destructive compensation.
      if (indexed === null) {
        if (primaryAttempted) await S.deleteRecord(pds, primary).catch(e => console.error('award rollback failed', e));
        if (copyAttempted) await S.deleteRecord(recipient, copy).catch(e => console.error('award copy rollback failed', e));
      }
      throw err;
    }
    return c.json<C.CreateAwardResponse>({ id, uri, title: req.title,
      ...(req.description ? { description: req.description } : {}), subject,
      league: D.toLeagueRef(l), awardedAt: record.awardedAt }, 201);
  });
  app.get('/profiles/:did', async c => {
    const viewer = c.get('did');
    const did = c.req.param('did');
    const mine = did === viewer;
    const [profile, leagues, viewerLeagues, awards] = await Promise.all([
      actor(deps, did), D.listLeaguesForMember(deps.db, did),
      mine ? Promise.resolve([]) : D.listLeaguesForMember(deps.db, viewer), D.listAwardsFor(deps.db, did),
    ]);
    const allowed = new Set(mine ? leagues.map(l => l.id) : viewerLeagues.map(l => l.id));
    const items: C.ProfileResponse['leagues'] = await Promise.all(leagues.filter(l => allowed.has(l.id)).map(async l => {
      const rounds = await D.listRoundInfos(deps.db, l, deps.now());
      // Final voting may extend beyond ends_at; the league finishes once the final ballot closes.
      const finished = rounds.every(r => r.status === 'closed');
      const base = { id: l.id, name: l.name, ...(l.icon ? { icon: l.icon } : {}) };
      if (finished) {
        const score = await standings(deps, l, viewer);
        return { ...base, status: 'finished' as const, finalRank: score.standings.find(s => s.actor.did === did)?.rank };
      }
      return { ...base, status: 'active' as const, round: { n: R.currentRoundN(rounds), of: rounds.length } };
    }));
    return c.json<C.ProfileResponse>({ actor: profile, leagues: items, awards: awards.filter(a => mine || allowed.has(a.league.id)) });
  });
  return app;
}
