-- Corte 7C: Driver app separation.
-- Adds DRIVER to app_role enum and driver_id reference on orders.

-- 1. DRIVER role (safe ADD VALUE, non-transactional in PG 12+)
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'DRIVER';

-- 2. driver_id on orders: which staff member (DRIVER role) is handling delivery
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS driver_id uuid NULL
    REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_driver_id ON public.orders(driver_id);
