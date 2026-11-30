-- Corte 7A: Real staff authentication foundation.
-- Adds CAJA role, staff_roles table, and paid_by column to orders.
-- DO NOT apply to production until Corte 7A is fully tested locally.
--
-- NOTE ON SCHEMA DRIFT: The orders table in production already has
-- payment_status and paid_at columns (confirmed in DATABASE_DRIFT_REPORT.md)
-- but they are absent from local migrations. We add them here with IF NOT EXISTS
-- guards so this migration is safe to apply both locally and against production.
--
-- payment_status enum drift: local enum is PENDIENTE/APROBADO/RECHAZADO/CANCELADO;
-- production uses AWAITING_PAYMENT/PAID/CANCELLED. The column is added as text
-- locally to avoid enum cast errors; production already has the correct type.

-- 1. Add CAJA to app_role enum (safe: ADD VALUE is non-transactional in PG)
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'CAJA';

-- 2. Create staff_roles table (source of truth for staff authorization)
CREATE TABLE IF NOT EXISTS public.staff_roles (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role       public.app_role NOT NULL,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_roles_role
  ON public.staff_roles(role);

-- 3. Add payment_status to orders if absent (drift: already exists in production)
--    Default matches local enum; production default is 'AWAITING_PAYMENT'.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'PENDIENTE';

-- 4. Add paid_at to orders if absent (drift: already exists in production)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS paid_at timestamptz NULL;

-- 5. Add paid_by to orders (uuid of the staff member who registered the payment)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS paid_by uuid NULL
    REFERENCES auth.users(id) ON DELETE SET NULL;

-- 6. Add method column to payments if absent (used by process_staff_payment)
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS method text NULL;

-- 7. RLS on staff_roles: only service_role can read/write.
--    Staff cannot see or modify their own role record.
ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY staff_roles_service_only
  ON public.staff_roles
  USING (false)
  WITH CHECK (false);
-- Service role bypasses RLS; this policy blocks all other roles.
