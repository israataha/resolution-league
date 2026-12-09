// A minimal slice of the Cloudflare D1 API. A real `D1Database` satisfies `Db` (see d1.ts), and
// tests run the same code over node:sqlite (see node-sqlite.ts).

export type SqlValue = string | number | null;

export interface DbResult<T = unknown> {
  results: T[];
  meta: { changes: number };
}

export interface DbStatement {
  bind(...values: SqlValue[]): DbStatement;
  all<T = Record<string, unknown>>(): Promise<DbResult<T>>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<DbResult>;
}

export interface Db {
  prepare(sql: string): DbStatement;
  /** Runs the statements in order in ONE transaction. If any fails, none are applied. */
  batch(statements: DbStatement[]): Promise<DbResult[]>;
}

// ---------- errors the API layer maps to HTTP ----------

/** A uniqueness rule was broken: already a member, already voted, already checked in, ... */
export class DbConflictError extends Error {
  readonly kind = 'conflict';
}
/** A referenced row does not exist (unknown league, unknown or expired invite, ...). */
export class DbNotFoundError extends Error {
  readonly kind = 'not_found';
}

/** Turns SQLite constraint failures into typed errors; anything else is rethrown as is. */
export function mapDbError(e: unknown, conflict: string, notFound = 'Not found.'): never {
  const message = e instanceof Error ? e.message : String(e);
  if (/UNIQUE constraint failed|PRIMARY KEY/i.test(message)) throw new DbConflictError(conflict, { cause: e });
  if (/FOREIGN KEY constraint failed/i.test(message)) throw new DbNotFoundError(notFound, { cause: e });
  throw e;
}

// ---------- small helpers ----------

export const all = async <T>(db: Db, sql: string, ...params: SqlValue[]): Promise<T[]> =>
  (await db.prepare(sql).bind(...params).all<T>()).results;

export const first = <T>(db: Db, sql: string, ...params: SqlValue[]): Promise<T | null> =>
  db.prepare(sql).bind(...params).first<T>();

export const run = (db: Db, sql: string, ...params: SqlValue[]) => db.prepare(sql).bind(...params).run();

export const stmt = (db: Db, sql: string, ...params: SqlValue[]) => db.prepare(sql).bind(...params);

export const nullable = <T extends SqlValue>(v: T | undefined): T | null => (v === undefined ? null : v);

/** Escapes `%`, `_` and `\` for a LIKE ... ESCAPE '\' pattern. */
export const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Placeholders for an IN list: "?,?,?". Only ever produces `?`, never user text. */
export const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(',');

const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // 31 chars, no look-alikes
/** Random lowercase id / invite code. */
export function randomCode(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
