-- migrate: compat 1.8.10
-- counterparty_business_id: the business id (Y-tunnus) of the other party of a bank row, "0112038-9", where the bank
-- sends one (organisation_id of the creditor or the debtor) and it has the shape and check digit of a business id. NULL
-- for a row whose source gives none. The trade register lookup asks by the id when a merchant's rows carry one.
-- The first start of a build that knows the column fills it from the payloads already stored (services/upgrade.ts).
-- Only adds a nullable column, which older code neither reads nor writes: 1.8.10 opens a database that has it, and a
-- row it stores has it empty until a newer build fills it again.
ALTER TABLE transactions ADD COLUMN counterparty_business_id TEXT;
