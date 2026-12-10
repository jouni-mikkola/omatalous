-- migrate: compat 1.8.10
-- Four fields of a bank row that some banks send and that were kept only inside the stored payload, each NULL for a
-- row whose source does not give it:
-- purchase_date: the day of the purchase or the order, where the bank tells it apart from the booking day.
-- balance_after_cents: the account's balance after the row, as the bank's own running balance says it. The rows of an
--   account chain by it, so a lost or doubled row shows.
-- bank_type: the bank's own words for the kind of row ("e-lasku", "Itsepalvelu", "Korttiosto"), as sent.
-- paying_card: the last four digits of the card that paid a row of an account. Nothing more of the number is stored.
-- The first start of a build that knows them fills them from the payloads already stored (services/upgrade.ts).
-- Only adds nullable columns, which older code neither reads nor writes: 1.8.10 opens a database that has them, and a
-- row it stores has them empty until a newer build fills them again.
ALTER TABLE transactions ADD COLUMN purchase_date TEXT;
ALTER TABLE transactions ADD COLUMN balance_after_cents INTEGER;
ALTER TABLE transactions ADD COLUMN bank_type TEXT;
ALTER TABLE transactions ADD COLUMN paying_card TEXT;
