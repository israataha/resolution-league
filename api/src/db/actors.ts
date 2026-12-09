// Actor profile cache (handle, display name, avatar, bio, pronouns). Droppable: refill from Bluesky.

import type * as C from '../contract';
import { toActor, type ActorRow } from './rows';
import { all, first, nullable, placeholders, run, type Db } from './types';

export async function upsertActor(db: Db, a: C.Actor, now = new Date().toISOString()): Promise<void> {
  await run(
    db,
    `INSERT INTO actors (did, handle, display_name, avatar, description, pronouns, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (did) DO UPDATE SET handle = excluded.handle, display_name = excluded.display_name, avatar = excluded.avatar,
       description = excluded.description, pronouns = excluded.pronouns, fetched_at = excluded.fetched_at`,
    a.did, a.handle, nullable(a.displayName), nullable(a.avatar), nullable(a.description), nullable(a.pronouns), now,
  );
}

export async function getActor(db: Db, did: string): Promise<{ actor: C.Actor; fetchedAt: string } | null> {
  const r = await first<ActorRow>(db, `SELECT * FROM actors WHERE did = ?`, did);
  return r ? { actor: toActor(r), fetchedAt: r.fetched_at } : null;
}

/** Cached actors by DID (missing DIDs are simply absent). Chunked to stay under D1's bound-parameter limit. */
export async function getActors(db: Db, dids: string[]): Promise<Map<string, C.Actor>> {
  const out = new Map<string, C.Actor>();
  const unique = [...new Set(dids)];
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    for (const r of await all<ActorRow>(db, `SELECT * FROM actors WHERE did IN (${placeholders(chunk.length)})`, ...chunk)) out.set(r.did, toActor(r));
  }
  return out;
}

/** DIDs that are missing or older than `olderThan` (ISO), i.e. worth refreshing. */
export async function staleActors(db: Db, dids: string[], olderThan: string): Promise<string[]> {
  const fresh = new Set<string>();
  const unique = [...new Set(dids)];
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    for (const r of await all<{ did: string }>(db, `SELECT did FROM actors WHERE fetched_at >= ? AND did IN (${placeholders(chunk.length)})`, olderThan, ...chunk)) fresh.add(r.did);
  }
  return unique.filter((d) => !fresh.has(d));
}
