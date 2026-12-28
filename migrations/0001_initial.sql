PRAGMA foreign_keys = ON;

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT 'Guest',
  recovery_hash TEXT UNIQUE,
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision >= 0),
  write_token TEXT NOT NULL DEFAULT '',
  book_order TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX accounts_activity ON accounts(updated_at);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_account ON sessions(account_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TABLE books (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY(account_id, id)
);

CREATE TABLE media (
  account_id TEXT NOT NULL,
  book_id TEXT NOT NULL,
  mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp')),
  encoded TEXT NOT NULL,
  PRIMARY KEY(account_id, book_id),
  FOREIGN KEY(account_id,book_id) REFERENCES books(account_id,id) ON DELETE CASCADE
);

CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  expiry INTEGER NOT NULL
);
CREATE INDEX rate_limits_expiry ON rate_limits(expiry);
