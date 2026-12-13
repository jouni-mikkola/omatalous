-- migrate: compat 1.8.10
-- A restored bank payment can move to a new local account when the bank is linked.
-- Its original ids let a later fetch recognise the existing payment. Only the owner can take verified local ids to another installation.
ALTER TABLE transactions ADD COLUMN import_account_id TEXT;
ALTER TABLE transactions ADD COLUMN import_payment_id TEXT;
-- Earlier holds can have disappeared by the time the owner exports the surviving one.
ALTER TABLE transactions ADD COLUMN import_ordinal INTEGER;
-- An earlier transfer did not say whether the account had already changed. Test
-- that account as a candidate, but never export it as a verified origin.
ALTER TABLE transactions ADD COLUMN import_account_hint TEXT;
CREATE INDEX idx_tx_awaiting_reference ON transactions(user_id, account_id, source, status)
  WHERE raw IS NULL AND bank_reference_key IS NULL;
