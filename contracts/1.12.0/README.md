# Contracts of 1.12.0

Frozen when 1.12.0 ships. Until then a later task may update these files (see `../README.md`). While 1.12.0 is
unreleased the test also demands that `schema.sql` equals the schema of a fresh database exactly, so a schema change
cannot pass without its dump.

Over 1.8.12 the schema adds the columns `transactions.purchase_date`, `transactions.balance_after_cents`,
`transactions.bank_type` and `transactions.paying_card` (0039). The migration carries the compat floor 1.8.10, so 1.8.10
opens a database that has it and a rollback keeps what it adds. The three `ops-*.json` files are copies of 1.8.12's. The
helper CLI (`cli-ops.ts`, `services/ops.ts`, `services/ops-validate.ts`, `scripts/ops-helper.sh`) did not change since
1.11.0.
