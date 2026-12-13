-- migrate: compat 1.8.10
-- The first local payment id separates two series with identical visible fields
-- when two files arrive before a fresh bank response. No bank identifier is stored here.
ALTER TABLE transactions ADD COLUMN import_first_id TEXT;
