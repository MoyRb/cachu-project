-- Security policies for Corte 8.
-- Applies RLS/policies that were missing from the original Corte 8 migrations.
-- All statements are idempotent.

-- 1. Lock down product_admin_log: no policies = anon/authenticated PostgREST access denied.
--    Service_role (API routes) bypasses RLS and is the only allowed writer/reader.
ALTER TABLE public.product_admin_log ENABLE ROW LEVEL SECURITY;

-- 2. Public read access for product images in Storage.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename  = 'objects'
      AND policyname = 'product_images_public_read'
  ) THEN
    CREATE POLICY product_images_public_read
      ON storage.objects FOR SELECT
      USING (bucket_id = 'product-images');
  END IF;
END $$;

-- 3. Categories: enable RLS with public read.
--    Products API embeds category name; anon SELECT must be allowed.
--    All writes go through service_role in staff API (bypasses RLS).
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename  = 'categories'
      AND policyname = 'categories_public_read'
  ) THEN
    CREATE POLICY categories_public_read
      ON public.categories
      FOR SELECT
      USING (true);
  END IF;
END $$;
