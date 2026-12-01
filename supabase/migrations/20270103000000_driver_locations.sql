-- Corte 7F: Real-time driver location tracking
-- UNIQUE(order_id) — one active location per order, assigned driver only.
-- NO write policy for anon/authenticated: all writes go through API route (service_role).
CREATE TABLE IF NOT EXISTS public.driver_locations (
  id          bigserial PRIMARY KEY,
  driver_id   uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id    bigint NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  lat         double precision NOT NULL CHECK (lat >= -90 AND lat <= 90),
  lng         double precision NOT NULL CHECK (lng >= -180 AND lng <= 180),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT driver_locations_unique_order UNIQUE (order_id)
);

CREATE INDEX IF NOT EXISTS idx_driver_locations_order ON public.driver_locations(order_id);
CREATE INDEX IF NOT EXISTS idx_driver_locations_driver ON public.driver_locations(driver_id);

ALTER TABLE public.driver_locations ENABLE ROW LEVEL SECURITY;

-- No write policies: service_role (API routes) bypasses RLS and handles all writes.
-- This prevents direct PostgREST writes from any authenticated client.

-- Customer reads only the location for their own active delivery (Realtime subscription)
CREATE POLICY driver_locations_customer_read
  ON public.driver_locations
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = driver_locations.order_id
        AND o.customer_id = auth.uid()
        AND o.status = 'EN_REPARTO'
    )
  );

-- Publish to Supabase Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.driver_locations;
