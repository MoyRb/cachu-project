-- Local reproduction of the production function create_order_with_items.
-- This function exists in production but was not tracked in a migration file.
-- Source: pg_dump of project mhqeehkakqaeqbwtlroq (read-only inspection, 2026-12-01).
-- Uses CREATE OR REPLACE so it is a no-op if the function already exists in production.
-- Must run AFTER 20260121231036_init_schema.sql (needs orders, order_items, enums).

CREATE OR REPLACE FUNCTION public.create_order_with_items(
  p_type             text,
  p_items            jsonb,
  p_notes            text             DEFAULT NULL,
  p_customer_name    text             DEFAULT NULL,
  p_customer_phone   text             DEFAULT NULL,
  p_address_json     jsonb            DEFAULT NULL,
  p_delivery_fee_cents integer        DEFAULT 0,
  p_subtotal_cents   integer          DEFAULT 0,
  p_total_cents      integer          DEFAULT 0
) RETURNS TABLE(order_id bigint, order_number integer)
LANGUAGE plpgsql
AS $_$
declare
  v_order_id     bigint;
  v_order_number int;
  v_order_date   date := current_date;
begin
  lock table public.orders in share row exclusive mode;

  select coalesce(max(o.order_number), 0) + 1
    into v_order_number
  from public.orders o
  where o.order_date = v_order_date;

  insert into public.orders (
    order_date, order_number, type, status,
    customer_name, customer_phone, address_json, notes,
    subtotal_cents, delivery_fee_cents, total_cents
  )
  values (
    v_order_date,
    v_order_number,
    p_type::order_type,
    'RECIBIDO'::order_status,
    p_customer_name,
    p_customer_phone,
    p_address_json,
    p_notes,
    p_subtotal_cents,
    p_delivery_fee_cents,
    p_total_cents
  )
  returning id into v_order_id;

  insert into public.order_items (
    order_id, product_id, name_snapshot, price_cents_snapshot, qty,
    station, status, notes, group_id
  )
  select
    v_order_id,

    case
      when jsonb_typeof(item->'product_id') = 'number'
        then (item->>'product_id')::bigint

      when jsonb_typeof(item->'product_id') = 'string'
       and (item->>'product_id') ~ '^\d+$'
        then (item->>'product_id')::bigint

      when jsonb_typeof(item->'product_id') = 'object'
       and (item->'product_id'->>'id') ~ '^\d+$'
        then (item->'product_id'->>'id')::bigint

      else null
    end,

    (item->>'name_snapshot')::text,
    (item->>'price_cents_snapshot')::int,
    coalesce((item->>'qty')::int, 1),
    (item->>'station')::station_type,
    'EN_COLA'::order_item_status,
    (item->>'notes')::text,
    (item->>'group_id')::text
  from jsonb_array_elements(p_items) as item;

  order_id     := v_order_id;
  order_number := v_order_number;
  return next;
end;
$_$;
