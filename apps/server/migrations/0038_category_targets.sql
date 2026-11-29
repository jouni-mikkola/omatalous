-- migrate: compat 1.8.10
-- The monthly target a user set for one consumption category (ADR 0033): one amount per user and category, the same every
-- month, replaced when changed and deleted when removed. A target of 0 is never stored. Only adds a table, which older
-- code neither reads nor writes: 0.64.0 opens a database that has it and a rollback keeps the targets.
-- category: a consumption category id; the route checks it, the table keeps any text so a later release can add categories.
-- monthly_cents: the target for a month, in cents.
CREATE TABLE category_targets (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  monthly_cents INTEGER NOT NULL CHECK (monthly_cents > 0),
  PRIMARY KEY (user_id, category)
);
