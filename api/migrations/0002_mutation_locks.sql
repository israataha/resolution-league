-- Short-lived cross-isolate leases for mutations spanning a PDS and the app index.
CREATE TABLE mutation_locks (
  key TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
