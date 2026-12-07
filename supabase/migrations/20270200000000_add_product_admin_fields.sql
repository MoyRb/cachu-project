ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS customization_config jsonb;

CREATE INDEX IF NOT EXISTS idx_products_is_archived ON public.products(is_archived);
