-- Corte 7A: Atomic, idempotent payment processing.
-- Replaces the three-step API route sequence with a single transaction.
-- SECURITY DEFINER so it runs with elevated privileges;
-- caller must be authenticated staff (enforced in the API route, not here).
--
-- Confirmed production schema (project mhqeehkakqaeqbwtlroq, 2026-11-30):
--   orders.payment_status : payment_status_type {AWAITING_PAYMENT, PAID, CANCELLED}
--   payments.status       : payment_status      {PENDIENTE, APROBADO, RECHAZADO, CANCELADO}
--
-- The UPDATE below sets orders.payment_status = 'PAID' — matches confirmed payment_status_type.
-- The INSERT below sets payments.status = 'APROBADO' — staff is physically confirming the
-- payment (cash/card in hand), so the record is immediately approved, not pending.
-- orders.payment_status = PAID and payments.status = APROBADO are coherent.

CREATE OR REPLACE FUNCTION public.process_staff_payment(
  p_order_id      bigint,
  p_amount_cents  int,
  p_method        text,
  p_staff_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_cents        int;
  v_payment_status     text;
  v_payment_id         bigint;
  v_finalize_result    jsonb;
BEGIN
  -- Validate method is not null or empty
  IF p_method IS NULL OR trim(p_method) = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_method');
  END IF;

  -- Defense-in-depth: verify caller has an active ADMIN or CAJA role.
  -- The API route already enforces this at the HTTP layer; this check prevents
  -- direct RPC abuse that bypasses the route entirely.
  IF NOT EXISTS (
    SELECT 1 FROM public.staff_roles
    WHERE user_id  = p_staff_user_id
      AND role     IN ('ADMIN', 'CAJA')
      AND is_active = true
  ) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unauthorized');
  END IF;

  -- Lock order row to prevent concurrent payments
  SELECT total_cents, payment_status::text
  INTO v_total_cents, v_payment_status
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'order_not_found');
  END IF;

  -- Reject any terminal state (not just duplicate payment, also CANCELLED orders).
  -- Handles both production enum (AWAITING_PAYMENT/PAID/CANCELLED) and
  -- local text column (PENDIENTE/APROBADO/CANCELADO).
  IF v_payment_status NOT IN ('AWAITING_PAYMENT', 'PENDIENTE') THEN
    RETURN jsonb_build_object('ok', false, 'reason',
      CASE
        WHEN v_payment_status IN ('PAID', 'APROBADO') THEN 'already_paid'
        WHEN v_payment_status IN ('CANCELLED', 'CANCELADO') THEN 'order_cancelled'
        ELSE 'invalid_payment_status'
      END,
      'payment_status', v_payment_status);
  END IF;

  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_amount');
  END IF;

  IF p_amount_cents <> v_total_cents THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'amount_mismatch',
                              'expected', v_total_cents, 'received', p_amount_cents);
  END IF;

  -- Insert payment record.
  -- payments.status = 'APROBADO': staff is physically confirming cash/card in hand.
  INSERT INTO public.payments (order_id, provider, status, amount_cents, method)
  VALUES (p_order_id, p_method, 'APROBADO', p_amount_cents, p_method)
  RETURNING id INTO v_payment_id;

  -- Update order: mark paid, record who authorized it.
  UPDATE public.orders
  SET payment_status = 'PAID',
      paid_at        = now(),
      paid_by        = p_staff_user_id,
      updated_at     = now()
  WHERE id = p_order_id;

  -- Finalize customer purchase (history snapshot + loyalty points) atomically.
  --
  -- Atomicity guarantee: finalize_customer_purchase runs in this same transaction.
  -- Any exception it raises (or a false ok result that we re-raise below) aborts
  -- the whole transaction — the payment INSERT and order UPDATE above are rolled
  -- back as well. The order returns to its pre-payment state so the operator can
  -- retry safely without risk of a second physical charge.
  --
  -- Anonymous orders (customer_id IS NULL) return {ok:true, reason:no_customer_id}
  -- — the payment commits normally, no history or points are created.
  SELECT public.finalize_customer_purchase(p_order_id) INTO v_finalize_result;

  IF (v_finalize_result->>'ok')::boolean = false THEN
    RAISE EXCEPTION 'finalize_customer_purchase failed: %', v_finalize_result->>'reason';
  END IF;

  RETURN jsonb_build_object(
    'ok',              true,
    'payment_id',      v_payment_id,
    'finalize_result', v_finalize_result
  );
END;
$$;

-- Revoke direct execution from non-privileged roles.
REVOKE EXECUTE ON FUNCTION public.process_staff_payment(bigint, int, text, uuid)
  FROM PUBLIC, anon, authenticated;

-- Explicit grant to service_role (needed after REVOKE FROM PUBLIC).
GRANT EXECUTE ON FUNCTION public.process_staff_payment(bigint, int, text, uuid)
  TO service_role;

-- Restrict and grant the two sibling SECURITY DEFINER RPCs as well.
REVOKE EXECUTE ON FUNCTION public.create_order_with_items(
  text, jsonb, text, text, text, jsonb, integer, integer, integer
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_with_items(
  text, jsonb, text, text, text, jsonb, integer, integer, integer
) TO service_role;

REVOKE EXECUTE ON FUNCTION public.finalize_customer_purchase(bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_customer_purchase(bigint)
  TO service_role;
