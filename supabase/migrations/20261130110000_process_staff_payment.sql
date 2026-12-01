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
  v_finalize_warning   text;
BEGIN
  -- Validate method is not null or empty
  IF p_method IS NULL OR trim(p_method) = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_method');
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
  -- local migration enum (PENDIENTE/APROBADO/CANCELADO).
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
  -- payments.status = 'APROBADO': staff is physically confirming the payment,
  -- so the record is immediately approved (confirmed production enum value).
  INSERT INTO public.payments (order_id, provider, status, amount_cents, method)
  VALUES (p_order_id, p_method, 'APROBADO', p_amount_cents, p_method)
  RETURNING id INTO v_payment_id;

  -- Update order: mark paid, record who authorized it.
  -- payment_status = 'PAID' matches production enum value.
  -- For local enum use 'APROBADO' instead.
  UPDATE public.orders
  SET payment_status = 'PAID',
      paid_at        = now(),
      paid_by        = p_staff_user_id,
      updated_at     = now()
  WHERE id = p_order_id;

  -- Finalize customer purchase (points + history snapshot).
  -- Errors are surfaced as finalize_warning in the response — the payment is committed
  -- regardless, but the caller must display the warning to the operator.
  BEGIN
    SELECT public.finalize_customer_purchase(p_order_id) INTO v_finalize_result;
  EXCEPTION WHEN OTHERS THEN
    v_finalize_warning := SQLERRM;
    v_finalize_result  := jsonb_build_object('ok', false, 'error', v_finalize_warning);
  END;

  RETURN jsonb_build_object(
    'ok',               true,
    'payment_id',       v_payment_id,
    'finalize_result',  v_finalize_result,
    'finalize_warning', v_finalize_warning  -- null if no error
  );
END;
$$;

-- Revoke execute from all roles; only service_role (which bypasses this) can call it.
REVOKE EXECUTE ON FUNCTION public.process_staff_payment(bigint, int, text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.process_staff_payment(bigint, int, text, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.process_staff_payment(bigint, int, text, uuid) FROM authenticated;

-- Also restrict existing RPCs that are SECURITY DEFINER (must run after they exist in DB).
-- Wrapped in DO blocks so the migration is idempotent when a function doesn't exist locally.
DO $$ BEGIN
  REVOKE EXECUTE ON FUNCTION public.create_order_with_items FROM PUBLIC, anon, authenticated;
EXCEPTION WHEN undefined_function THEN NULL;
END $$;
DO $$ BEGIN
  REVOKE EXECUTE ON FUNCTION public.finalize_customer_purchase FROM PUBLIC, anon, authenticated;
EXCEPTION WHEN undefined_function THEN NULL;
END $$;
