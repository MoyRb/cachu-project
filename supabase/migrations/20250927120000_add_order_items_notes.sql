-- Adds `notes` column to order_items.
-- Registered as 20250927120000 in production migration history — do NOT rename.
--
-- Local-ordering fix: wrapped in a DO block so this migration is a no-op when
-- order_items does not yet exist (e.g. fresh `db reset` where init_schema runs
-- after this file due to the 2025 < 2026 timestamp gap). The column is then
-- added by the companion migration 20260122000000_add_order_items_notes_compat.sql,
-- which runs after init_schema.  In production order_items already exists, so
-- the ALTER TABLE runs normally and the compat migration is a safe no-op.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'order_items'
  ) THEN
    ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS notes text;
  END IF;
END $$;
