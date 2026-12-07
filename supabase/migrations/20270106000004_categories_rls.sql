-- RLS for categories table.
-- Public read is needed: products API embeds category name.
-- All writes are via service_role in staff API (bypasses RLS).
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

CREATE POLICY categories_public_read
  ON public.categories
  FOR SELECT
  USING (true);
