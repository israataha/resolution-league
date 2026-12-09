// TEST-ONLY adapter: implements `Db` over Node's built-in node:sqlite so the same migrations and
// repository code run in plain Node. Never imported by the Worker.

import { DatabaseSync } from 'node:sqlite';
import type { Db, DbResult, DbStatement, SqlValue } from './types';

class Statement implements DbStatement {
  constructor(
    readonly db: DatabaseSync,
    readonly sql: string,
    readonly params: SqlValue[] = [],
  ) {}

  bind(...values: SqlValue[]) {
    return new Statement(this.db, this.sql, values);
  }

  /** Synchronous core, shared with batch(). */
  exec(): DbResult {
    const s = this.db.prepare(this.sql);
    if (s.columns().length > 0) return { results: s.all(...this.params), meta: { changes: 0 } };
    return { results: [], meta: { changes: Number(s.run(...this.params).changes) } };
  }

  async all<T>() {
    return this.exec() as DbResult<T>;
  }
  async first<T>() {
    return ((this.db.prepare(this.sql).get(...this.params) as T | undefined) ?? null);
  }
  async run() {
    return this.exec();
  }
}

export function nodeDb(file = ':memory:'): Db & { raw: DatabaseSync } {
  const raw = new DatabaseSync(file); // foreign keys are on by default, like D1
  return {
    raw,
    prepare: (sql) => new Statement(raw, sql),
    async batch(statements) {
      raw.exec('BEGIN');
      try {
        const out = statements.map((s) => (s as Statement).exec());
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
