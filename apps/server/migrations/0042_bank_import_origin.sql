-- migrate: compat 1.8.10
-- A restored bank payment can move to a new local account when the bank is linked.
-- Its original ids let a later fetch recognise the existing payment. Only a changed local id follows the owner on another transfer.
ALTER TABLE transactions ADD COLUMN import_account_id TEXT;
ALTER TABLE transactions ADD COLUMN import_payment_id TEXT;
CREATE INDEX idx_tx_awaiting_reference ON transactions(user_id, account_id, source, status)
  WHERE raw IS NULL AND bank_reference_key IS NULL;
