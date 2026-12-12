-- migrate: compat 1.8.10
-- A reference can occur on several purchases, including days outside the overlap. Its account-scoped
-- digest lets a fetch find those rows without loading all the bank responses. Older builds ignore it.
-- Release upgrades derive missing keys from the stored bank fields. Files need no key.
ALTER TABLE transactions ADD COLUMN bank_reference_key TEXT;
CREATE INDEX idx_tx_bank_reference ON transactions(user_id, account_id, bank_reference_key, status)
  WHERE bank_reference_key IS NOT NULL;
