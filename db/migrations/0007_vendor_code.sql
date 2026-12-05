-- Vendor code (the internal "A31" style number), optional and admin-only.
--
-- Idempotent. lib/vendors/schema.ts runs the same statement on a database where
-- this file has not been applied.

BEGIN;

ALTER TABLE vendors ADD COLUMN IF NOT EXISTS code text;

COMMIT;
