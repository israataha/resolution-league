import { first, randomCode, run, DbConflictError, type Db } from './types';

/**
 * Fail fast on overlapping edits across Worker isolates. A lease outlives the bounded PDS
 * requests, and expires after a crashed Worker so a goal is never locked permanently.
 */
export async function withMutationLock<T>(db: Db, key: string, now: number, fn: () => Promise<T>): Promise<T> {
  const owner = randomCode(24);
  const acquired = await first<{ owner: string }>(db,
    `INSERT INTO mutation_locks (key, owner, expires_at) VALUES (?1, ?2, ?3)
     ON CONFLICT (key) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at
       WHERE mutation_locks.expires_at <= ?4 RETURNING owner`, key, owner, now + 10 * 60_000, now);
  if (acquired?.owner !== owner) throw new DbConflictError('This goal is being updated. Try again shortly.');
  try { return await fn(); }
  finally {
    await run(db, `DELETE FROM mutation_locks WHERE key = ? AND owner = ?`, key, owner)
      .catch(e => console.error('mutation lease release failed', e));
  }
}
