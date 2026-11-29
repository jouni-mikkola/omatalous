# Contracts of 1.8.12

Frozen when 1.8.12 ships. Until then a later task may update these files (see `../README.md`). While 1.8.12 is
unreleased the test also demands that `schema.sql` equals the schema of a fresh database exactly, so a schema change
cannot pass without its dump.

Over 1.6.3 the schema adds the table `transaction_notes` (0036), the table `transaction_parts` (0037) and the table
`category_targets` (0038). 0036 carries the compat floor 1.8.10, 0037 carries the compat floor 0.64.0 and 0038 carries
the compat floor 1.8.10. The three `ops-*.json` files are copies of 1.6.3's. The helper CLI (`cli-ops.ts`,
`services/ops.ts`, `services/ops-validate.ts`, `scripts/ops-helper.sh`) did not change since 1.8.10.
