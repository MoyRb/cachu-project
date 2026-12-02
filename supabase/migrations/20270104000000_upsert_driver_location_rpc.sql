-- Corte 7G: Atomic rate-limited upsert for driver locations.
-- Replaces the two-step (SELECT rate-limit + upsert) in the API route
-- with a single transactional function that holds a row lock, preventing
-- concurrent requests from both bypassing the 5-second rate-limit.
--
-- Returns:
--   { "ok": true }                    — location saved
--   { "ok": false, "reason": "too_soon" }  — rate-limit active (< 5 s since last update)

CREATE OR REPLACE FUNCTION public.upsert_driver_location(
  p_driver_id  uuid,
  p_order_id   bigint,
  p_lat        double precision,
  p_lng        double precision
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_last_updated timestamptz;
BEGIN
  -- Lock the existing row (if any) so concurrent calls serialize here.
  SELECT updated_at
  INTO   v_last_updated
  FROM   public.driver_locations
  WHERE  order_id = p_order_id
  FOR UPDATE;

  -- Rate-limit check: reject if last update was < 5 seconds ago.
  IF v_last_updated IS NOT NULL AND
     EXTRACT(EPOCH FROM (now() - v_last_updated)) < 5 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_soon');
  END IF;

  -- Atomic upsert — no gap between check and write.
  INSERT INTO public.driver_locations (driver_id, order_id, lat, lng, updated_at)
  VALUES (p_driver_id, p_order_id, p_lat, p_lng, now())
  ON CONFLICT ON CONSTRAINT driver_locations_unique_order
  DO UPDATE SET
    driver_id  = EXCLUDED.driver_id,
    lat        = EXCLUDED.lat,
    lng        = EXCLUDED.lng,
    updated_at = EXCLUDED.updated_at;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Only service_role (used by API routes) may call this function.
REVOKE EXECUTE ON FUNCTION public.upsert_driver_location(uuid, bigint, double precision, double precision)
  FROM PUBLIC, anon, authenticated;
