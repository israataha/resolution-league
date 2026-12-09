// TEST-ONLY: a fresh in-memory app database with every migration applied.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { nodeDb } from '../db/node-sqlite';

const migrationsDir = join(import.meta.dirname, '../../migrations');

export function freshDb() {
  const d = nodeDb();
  for (const f of readdirSync(migrationsDir).filter((n) => n.endsWith('.sql')).sort()) d.raw.exec(readFileSync(join(migrationsDir, f), 'utf8'));
  return d;
}
