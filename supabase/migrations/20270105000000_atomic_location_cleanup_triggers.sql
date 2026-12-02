-- Corte 7G (R1): Atomic driver_locations cleanup via DB triggers.
--
-- Privacy guarantee: a driver's last known position MUST be deleted in the
-- same transaction as the event that makes the location irrelevant:
--   • reassignment / unassignment (driver_id changes)
--   • delivery completion (status → ENTREGADO)
--
-- Using triggers ensures atomicity regardless of which code path triggers
-- the order UPDATE — the application layer cannot forget to clean up.

-- ── 1. Trigger function: clean up on driver reassignment ─────────────────────

CREATE OR REPLACE FUNCTION public.cleanup_driver_locations_on_reassign()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Fire only when driver_id actually changes (covers assign, unassign, re-assign).
  IF OLD.driver_id IS DISTINCT FROM NEW.driver_id THEN
    DELETE FROM public.driver_locations WHERE order_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_driver_id_changed ON public.orders;
CREATE TRIGGER trg_orders_driver_id_changed
  AFTER UPDATE OF driver_id ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.cleanup_driver_locations_on_reassign();

-- ── 2. Trigger function: clean up on delivery completion ─────────────────────

CREATE OR REPLACE FUNCTION public.cleanup_driver_locations_on_delivered()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Fire only on the transition TO ENTREGADO (not on re-updates of the same status).
  IF NEW.status = 'ENTREGADO' AND (OLD.status IS DISTINCT FROM NEW.status) THEN
    DELETE FROM public.driver_locations WHERE order_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_status_entregado ON public.orders;
CREATE TRIGGER trg_orders_status_entregado
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.cleanup_driver_locations_on_delivered();

-- Revoke direct execute from non-service roles (functions are SECURITY DEFINER,
-- called only by triggers — not directly by application code).
REVOKE EXECUTE ON FUNCTION public.cleanup_driver_locations_on_reassign() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cleanup_driver_locations_on_delivered() FROM PUBLIC, anon, authenticated;
