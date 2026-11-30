-- Corte 7A: RLS policies for public-facing tables.
-- API routes use SUPABASE_SERVICE_ROLE_KEY which bypasses RLS.
-- These policies protect against direct PostgREST access with the anon key.
-- DO NOT apply to production until tested locally.

-- ── products (public read-only) ───────────────────────────────────────────
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

CREATE POLICY products_public_read
  ON public.products
  FOR SELECT
  USING (true);
-- INSERT/UPDATE/DELETE: no policy = denied for anon and authenticated.
-- Staff uses service_role which bypasses RLS.

-- ── orders (customers see only their own) ────────────────────────────────
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- Authenticated clients can only see their own orders
CREATE POLICY orders_customer_read_own
  ON public.orders
  FOR SELECT
  USING (customer_id = auth.uid());

-- No INSERT/UPDATE/DELETE policy for anon/authenticated.
-- All order writes go through API routes with service_role.

-- ── customer_order_history ───────────────────────────────────────────────
ALTER TABLE public.customer_order_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY history_customer_read_own
  ON public.customer_order_history
  FOR SELECT
  USING (customer_id = auth.uid());

-- ── loyalty_accounts ─────────────────────────────────────────────────────
ALTER TABLE public.loyalty_accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY loyalty_customer_read_own
  ON public.loyalty_accounts
  FOR SELECT
  USING (user_id = auth.uid());
-- No write policies: points modified only via finalize_customer_purchase (SECURITY DEFINER).

-- ── payments (service_role only) ─────────────────────────────────────────
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
-- No SELECT/INSERT/UPDATE/DELETE policies = denied to anon and authenticated.
-- Only service_role (via API routes) can access payments.

-- ── loyalty_ledger (service_role only) ───────────────────────────────────
ALTER TABLE public.loyalty_ledger ENABLE ROW LEVEL SECURITY;
-- No policies = all access denied except service_role.

-- ── staff_roles (already locked in Task 4 migration) ─────────────────────
-- ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY already applied.
-- Policy 'staff_roles_service_only' already created.

-- ── order_items (derive from order ownership) ─────────────────────────────
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

-- A customer can read items from their own orders
CREATE POLICY order_items_customer_read_own
  ON public.order_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.customer_id = auth.uid()
    )
  );
-- No write policies: all writes through API routes with service_role.
