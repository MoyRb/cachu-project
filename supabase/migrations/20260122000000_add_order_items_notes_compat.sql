-- Companion to 20250927120000_add_order_items_notes.sql.
-- Runs AFTER 20260121231036_init_schema.sql (which creates order_items), ensuring
-- the notes column is present in a fresh local db reset.
-- In production order_items already has the column, so IF NOT EXISTS is a no-op.
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS notes text;
