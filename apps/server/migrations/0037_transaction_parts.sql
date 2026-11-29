-- migrate: compat 0.64.0
-- The parts of a bank row the household split between categories (ADR 0032), one row per part, numbered from 0. The
-- bank's row is not changed. A part is the user's own word: a sync never writes, replaces or deletes one, and a row's
-- delete takes its parts with it. The route keeps the parts of a row at two or more, adding up to its amount.
-- Only adds a table, which older code neither reads nor writes: 0.64.0 opens a database that has it and a rollback
-- keeps it.
CREATE TABLE transaction_parts (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  seq            INTEGER NOT NULL CHECK (seq >= 0),
  amount_cents   INTEGER NOT NULL CHECK (amount_cents != 0),
  category       TEXT NOT NULL,
  PRIMARY KEY (user_id, transaction_id, seq)
) WITHOUT ROWID;
