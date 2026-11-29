-- migrate: compat 1.8.10
-- A note the user wrote on a row ("what was this payment?"). One note per user and row. It lives in a table of its own
-- because a sync rewrites the bank's rows; a note goes with its row (ON DELETE CASCADE), and a pending row that becomes
-- booked and the merge of two accounts hand it to the row that takes over.
-- search_text is the note folded the way transactions.search_text is, so a search reads both alike.
-- Only a table is added, so 1.8.10 opens a database that has it and a rollback keeps the notes.
CREATE TABLE transaction_notes (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  note           TEXT NOT NULL CHECK (length(note) BETWEEN 1 AND 200),
  search_text    TEXT NOT NULL,
  noted_at       TEXT NOT NULL,
  PRIMARY KEY (user_id, transaction_id)
) WITHOUT ROWID;
