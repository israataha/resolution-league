// Invite codes. They only ever live in this database.

import { all, first, mapDbError, nullable, randomCode, run, type Db } from './types';

export interface InviteRow {
  code: string;
  league_id: string;
  created_by: string;
  created_at: string;
  expires_at: string | null;
  use_count: number;
}

export interface CreateInvite {
  leagueId: string;
  createdBy: string;
  /** Leave out to generate one. A taken explicit code throws DbConflictError. */
  code?: string;
  expiresAt?: string;
  now?: string;
}

export async function createInvite(db: Db, o: CreateInvite): Promise<InviteRow> {
  const createdAt = o.now ?? new Date().toISOString();
  for (let attempt = 0; ; attempt++) {
    const code = o.code ?? randomCode(8);
    try {
      await run(db, `INSERT INTO invites (code, league_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`, code, o.leagueId, o.createdBy, createdAt, nullable(o.expiresAt));
      return { code, league_id: o.leagueId, created_by: o.createdBy, created_at: createdAt, expires_at: o.expiresAt ?? null, use_count: 0 };
    } catch (e) {
      // A generated code that collides is retried; an explicit one is the caller's problem.
      if (o.code === undefined && attempt < 5 && /UNIQUE|PRIMARY KEY/i.test(String(e))) continue;
      mapDbError(e, 'That invite code is taken.', 'League not found.');
    }
  }
}

/** The invite and whether it has expired at `now`. Null if the code is unknown. */
export async function getInvite(db: Db, code: string, now = new Date().toISOString()): Promise<{ invite: InviteRow; expired: boolean } | null> {
  const invite = await first<InviteRow>(db, `SELECT * FROM invites WHERE code = ?`, code);
  return invite ? { invite, expired: invite.expires_at !== null && invite.expires_at <= now } : null;
}

export const listInvites = (db: Db, leagueId: string) => all<InviteRow>(db, `SELECT * FROM invites WHERE league_id = ? ORDER BY created_at`, leagueId);

export const deleteInvite = async (db: Db, code: string) => (await run(db, `DELETE FROM invites WHERE code = ?`, code)).meta.changes > 0;
