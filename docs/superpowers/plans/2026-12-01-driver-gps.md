# Driver Panel & GPS Tracking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the driver panel (assignment from staff, filtered views, Google Maps, history) and add real-time GPS tracking with Leaflet so customers can follow their delivery.

**Architecture:** Three independent cortes on branch `feature/v2-security-hardening` from commit `f16dc19`. Corte 7D is docs-only. 7E extends the existing driver API + staff UI to support driver assignment, filtered order views, and delivery history. 7F adds a `driver_locations` table with strict RLS, a POST API for driver position updates, a GET API for customer polling/Realtime, and a Leaflet map page on the customer portal.

**Tech Stack:** Next.js 16 App Router, TypeScript, Supabase (Auth + PostgreSQL + Realtime), Leaflet + OpenStreetMap (new dependency), Playwright (E2E with fake geolocation), Vitest (unit).

**Spec:** `docs/CORTE_7C_REPORT.md`, original user request (Corte 7D/7E/7F in conversation).

## Global Constraints

- Branch: `feature/v2-security-hardening` — no push to main, no remote migrations, no Vercel deploy.
- Language: Spanish UI copy throughout; variable/function names in English.
- Identity: CACHUBURGER brand on all new pages.
- Auth: all API routes use `getStaffContext` (Bearer JWT) or customer Bearer. No x-role headers trusted.
- APP_MODE validated server-side; explicit allow-lists per mode and method enforced by middleware.
- State machine: LISTO_PARA_ENTREGAR → EN_REPARTO → ENTREGADO. No backward transitions from server.
- Driver role restriction: a DRIVER user can only transition orders where `driver_id = their own userId`; ADMIN can transition any.
- GPS security: `driver_locations` has NO write policy for anon/authenticated — all writes go through API route using service_role. Customer read RLS for Realtime only. `driver_id` on POST is always `auth.userId` from server — ADMIN cannot spoof another driver's location.
- GPS write guard: POST /api/driver/locations validates role=DRIVER or ADMIN, order status=EN_REPARTO, order.driver_id=auth.userId (DRIVER) or rejects. Rate-limit: reject if `updated_at` < 5 s ago (409 Too Soon).
- driver_locations unique per order: UNIQUE(order_id) — one active location per delivery. On reassign or ENTREGADO/CANCELADO: delete driver_locations for that order_id.
- Assign-driver: validate target user has role=DRIVER and is_active=true before assigning. Only DELIVERY orders eligible. Transitions atomic via check-then-update.
- Leaflet icons: local copies in `public/leaflet/` — no CDN dependency. dynamic import with `ssr: false`. OSM tile attribution required: `© OpenStreetMap contributors`.
- Location update interval: 8 seconds. Stale threshold: 30 seconds since `updated_at`.
- Coordinates validation: lat in `[-90, 90]`, lng in `[-180, 180]`, both required finite numbers. CHECK constraints in SQL.
- No location stored outside an active delivery (`EN_REPARTO` status required on POST).
- Driver consent: request geolocation permission with explicit consent UI before watchPosition.
- Driver resume: if order is EN_REPARTO on page load, auto-resume watchPosition.
- Polling fallback: customer tracking page polls GET /tracking every 15 s alongside Realtime.
- Stale timer: re-evaluate stale warning via setInterval on customer map, not only on data events.
- Skipped tests are NOT considered passing — all skips must be explained in the ledger.
- Commits: local only. Frequent small commits per task.
- No cron block added to vercel.json (cron disabled).

## Review Focus

1. **Driver A sees Driver B's orders** — `GET /api/driver/orders` must filter `driver_id = auth.userId` for DRIVER role; test with two driver tokens that have different assigned orders. Covered in Task 2 unit tests.
2. **Customer A queries Customer B's tracking** — `GET /api/customer/orders/[id]/tracking` must verify `order.customer_id = auth.uid()`; test with two customer tokens. Covered in Task 4 unit tests.
3. **Location stored for non-active delivery** — `POST /api/driver/locations` must reject if order status ≠ `EN_REPARTO`; test with status `LISTO_PARA_ENTREGAR`. Covered in Task 4 unit tests.
4. **Invalid coordinates accepted** — lat > 90, lng > 180, NaN, null — all must return 422. Covered in Task 4 unit tests.
5. **Stale location not flagged to customer** — customer map must show warning when `updated_at` > 30 s ago; test by rendering with an old timestamp. Covered in Task 5 component test.

---

## File Map

| File | Action | Task |
|---|---|---|
| `docs/VERCEL_SETUP.md` | Create | 1 |
| `docs/PROGRESS.md` | Create | 1 |
| `src/app/api/staff/drivers/route.ts` | Create | 2 |
| `src/app/api/orders/[id]/assign-driver/route.ts` | Create | 2 |
| `src/app/api/driver/orders/route.ts` | Modify (add driver filter) | 2 |
| `src/app/api/driver/orders/[id]/status/route.ts` | Modify (validate ownership) | 2 |
| `tests/unit/api-driver-assignment.test.ts` | Create | 2 |
| `src/components/staff/AssignDriverModal.tsx` | Create | 3 |
| `src/app/caja/page.tsx` | Modify (add assign-driver UI) | 3 |
| `src/app/driver/orders/page.tsx` | Modify (Maps button, assigned-only label) | 3 |
| `src/app/api/driver/history/route.ts` | Create | 3 |
| `src/app/driver/history/page.tsx` | Create | 3 |
| `supabase/migrations/20270103000000_driver_locations.sql` | Create | 4 |
| `src/app/api/driver/locations/route.ts` | Create | 4 |
| `src/app/api/customer/orders/[id]/tracking/route.ts` | Create | 4 |
| `tests/unit/api-driver-locations.test.ts` | Create | 4 |
| `src/app/driver/orders/page.tsx` | Modify (add GPS watchPosition) | 5 |
| `src/components/driver/TrackingMap.tsx` | Create | 5 |
| `src/app/cliente/seguimiento/[orderId]/page.tsx` | Create | 5 |
| `src/app/api/customer/current-delivery/route.ts` | Create | 5 |
| `src/app/cliente/page.tsx` | Modify (add tracking link) | 5 |
| `tests/e2e/gps-tracking.spec.ts` | Create | 5 |
| `tests/e2e/globalSetup.ts` | Modify (second driver + customer) | 5 |
| `docs/CORTE_7D_REPORT.md` | Create | 6 |
| `docs/CORTE_7E_REPORT.md` | Create | 6 |
| `docs/CORTE_7F_REPORT.md` | Create | 6 |
| `docs/PROGRESS.md` | Update | 6 |

---

### Task 1: Corte 7D — Vercel Project Documentation

**Files:**
- Create: `docs/VERCEL_SETUP.md`
- Create: `docs/PROGRESS.md`

**Interfaces:**
- Produces: nothing consumed by later tasks (docs only).

- [ ] **Step 1: Create `docs/VERCEL_SETUP.md`**

Document four Vercel projects. Each section: project name, APP_MODE, all required env vars, initial route, PWA manifest values. Use this exact structure:

```
# CACHUBURGER — Vercel Project Setup Guide

## Overview
Four independent Vercel projects, same repo (cachu-project), same Supabase.

## Projects

### cachuburger-clientes  (APP_MODE=customer)
- start_url: /cliente
- Env vars: NEXT_PUBLIC_APP_MODE=customer, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
- Allowed routes: /, /cliente/*, /staff/login, /api/orders/*, /api/auth/*, /api/customer/*

### cachuburger-kiosco  (APP_MODE=kiosk)
- start_url: /kiosco
- Env vars: NEXT_PUBLIC_APP_MODE=kiosk, ..., KIOSK_DEVICE_TOKEN
- Allowed routes: /, /kiosco/*, /api/orders/*, /api/kiosk/*

### cachuburger-staff  (APP_MODE=staff)
- start_url: /caja
- Env vars: NEXT_PUBLIC_APP_MODE=staff, ..., CRON_SECRET
- cron in vercel.json: { "crons": [{ "path": "/api/cron/cleanup-orders", "schedule": "59 5 * * *" }] }
- Allowed routes: all (middleware allows all, auth per handler)

### cachuburger-repartidor  (APP_MODE=driver)
- start_url: /driver/orders
- Env vars: NEXT_PUBLIC_APP_MODE=driver, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
- Allowed routes: /, /driver/*, /api/driver/*

## Deployment Procedure
1. Create project in Vercel, link to repo main branch.
2. Set env vars per section above.
3. Set Root Directory to repo root (no subdirectory).
4. For cachuburger-staff only: add crons block to vercel.json (do not add to others).
5. Apply pending migrations before first deploy:
   npx supabase db push --linked  (Corte 7A–7F migrations, ~10 pending)
6. Verify PWA manifest at /manifest.webmanifest for each project.
```

- [ ] **Step 2: Create `docs/PROGRESS.md`** with current status of all cortes (7A–7C done, 7D–7F in progress).

- [ ] **Step 3: Commit**

```bash
git add docs/VERCEL_SETUP.md docs/PROGRESS.md
git commit -m "docs(corte-7d): Vercel 4-project setup guide and progress tracker"
```

---

### Task 2: Driver Assignment API

**Files:**
- Create: `src/app/api/staff/drivers/route.ts`
- Create: `src/app/api/orders/[id]/assign-driver/route.ts`
- Modify: `src/app/api/driver/orders/route.ts`
- Modify: `src/app/api/driver/orders/[id]/status/route.ts`
- Create: `tests/unit/api-driver-assignment.test.ts`

**Interfaces:**
- Consumes: `getStaffContext`, `ensureStaffRole`, `getSupabaseAdmin` (existing patterns from `src/lib/staff-auth.ts`, `src/lib/supabase/admin.ts`).
- Produces:
  - `GET /api/staff/drivers` → `{ drivers: { id: string; email: string }[] }` (ADMIN only)
  - `PATCH /api/orders/[id]/assign-driver` body `{ driver_id: string | null }` → `{ order: { id, order_number, driver_id } }` (ADMIN only)
  - Modified `GET /api/driver/orders`: adds `driver_id = auth.userId` filter when `role === 'DRIVER'`; ADMIN still gets all.
  - Modified `PATCH /api/driver/orders/[id]/status`: rejects EN_REPARTO if `order.driver_id !== auth.userId` and role is DRIVER (ADMIN exempt).

- [ ] **Step 1: Write failing unit tests**

File: `tests/unit/api-driver-assignment.test.ts`

```ts
// GET /api/staff/drivers
test('ADMIN gets driver list', ...)         // expects 200, body.drivers is array
test('PLANCHA gets 403', ...)               // ensureStaffRole check

// PATCH /api/orders/[id]/assign-driver
test('ADMIN assigns driver returns 200', ...)       // body.order.driver_id === driverUserId
test('ADMIN unassigns driver (null)', ...)           // body.order.driver_id === null
test('PLANCHA assign returns 403', ...)
test('non-existent order returns 404', ...)

// GET /api/driver/orders — driver filter
test('DRIVER token only gets own assigned orders', ...)   // mock driver_id filter applied
test('ADMIN token gets all delivery orders', ...)

// PATCH status ownership
test('DRIVER cannot EN_REPARTO on order assigned to other driver', ...)  // expects 403
test('DRIVER can EN_REPARTO on own assigned order', ...)                  // expects 200
```

Run: `npx vitest run tests/unit/api-driver-assignment.test.ts`
Expected: FAIL (files don't exist yet)

- [ ] **Step 2: Create `src/app/api/staff/drivers/route.ts`**

`GET(request: NextRequest): Promise<NextResponse>` — ADMIN only.

Uses `getSupabaseAdmin().from('staff_roles').select('user_id, role').eq('role', 'DRIVER').eq('is_active', true)`, then for each `user_id` calls `supabase.auth.admin.getUserById(id)` to get `email`. Returns `{ drivers: [{ id, email }] }`.

- [ ] **Step 3: Create `src/app/api/orders/[id]/assign-driver/route.ts`**

`PATCH(request, { params })` — ADMIN only. Body: `{ driver_id: string | null }`.

Validates `driver_id` is a valid UUID string or null. When non-null: verifies target user has `staff_roles.role = 'DRIVER' AND is_active = true` (400 if not). Checks order exists and type=DELIVERY. Updates `orders.driver_id`. **On driver_id change (including unassign): deletes `driver_locations` where `order_id = orderId`.** Returns `{ order: { id, order_number, driver_id } }`.

- [ ] **Step 4: Modify `src/app/api/driver/orders/route.ts`**

After `ensureStaffRole(auth.role, ['DRIVER', 'ADMIN'])`, add:

```ts
// DRIVER sees only their assigned orders; ADMIN sees all
if (auth.role === 'DRIVER') {
  query = query.eq('driver_id', auth.userId);
}
```

- [ ] **Step 5: Modify `src/app/api/driver/orders/[id]/status/route.ts`**

After fetching the order, add ownership check before updating:

```ts
if (auth.role === 'DRIVER' && order.driver_id !== auth.userId) {
  return jsonError('Forbidden', 403);
}
// Also reject EN_REPARTO if no driver assigned
if (status === 'EN_REPARTO' && !order.driver_id) {
  return jsonError('No driver assigned to this order', 400);
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run tests/unit/api-driver-assignment.test.ts`
Expected: all PASS

- [ ] **Step 7: Run full Vitest suite to verify no regressions**

Run: `npx vitest run`
Expected: all pass

- [ ] **Step 8: Commit**

```bash
git add src/app/api/staff/drivers/route.ts \
  src/app/api/orders/[id]/assign-driver/route.ts \
  src/app/api/driver/orders/route.ts \
  src/app/api/driver/orders/[id]/status/route.ts \
  tests/unit/api-driver-assignment.test.ts
git commit -m "feat(corte-7e): driver assignment API — assign-driver endpoint + ownership enforcement"
```

---

### Task 3: Driver Panel UI + Staff Assignment + History

**Files:**
- Create: `src/components/staff/AssignDriverModal.tsx`
- Modify: `src/app/caja/page.tsx`
- Modify: `src/app/driver/orders/page.tsx`
- Create: `src/app/api/driver/history/route.ts`
- Create: `src/app/driver/history/page.tsx`

**Interfaces:**
- Consumes:
  - `GET /api/staff/drivers` → `{ drivers: { id: string; email: string }[] }` (Task 2)
  - `PATCH /api/orders/[id]/assign-driver` (Task 2)
  - `GET /api/driver/history` (this task) → `{ orders: DeliveryOrder[] }`
- Produces:
  - `GET /api/driver/history` → `{ orders: DeliveryOrder[] }` — ENTREGADO orders where `driver_id = auth.userId`, ordered desc by `updated_at`, last 30 days.
  - `AssignDriverModal` props: `{ orderId: number; onClose: () => void; onAssigned: () => void; token: string }`.

- [ ] **Step 1: Create `src/app/api/driver/history/route.ts`**

`GET` — DRIVER or ADMIN. Query: `type = DELIVERY AND status = ENTREGADO`. DRIVER adds `driver_id = auth.userId`. ADMIN sees all. 30-day lookback: `created_at >= now() - interval '30 days'`. Returns same `DeliveryOrder` shape as `GET /api/driver/orders`.

- [ ] **Step 2: Create `src/components/staff/AssignDriverModal.tsx`**

Client component. Props: `{ orderId: number; currentDriverId: string | null; onClose: () => void; onAssigned: () => void; token: string }`.

On mount, fetch `GET /api/staff/drivers` to populate a `<select>` of drivers. Submit calls `PATCH /api/orders/${orderId}/assign-driver` with selected `driver_id` or `null`. On success: calls `onAssigned()` then `onClose()`. Shows loading and error states.

- [ ] **Step 3: Modify `src/app/caja/page.tsx`**

In the today's orders list (where `TodayOrder` items are rendered), add for DELIVERY orders:
- Show current assigned driver email (or "Sin repartidor") next to the order.
- "Asignar" button that opens `<AssignDriverModal>`.

Import `AssignDriverModal` dynamically (`ssr: false` not needed here — it's a client component in a client page).

The staff session JWT is already available in `useCajaSession` hook — pass it as `token` prop.

- [ ] **Step 4: Modify `src/app/driver/orders/page.tsx`**

For each order card, add:
1. **Google Maps button** linking to `https://maps.google.com/maps?q=${encodeURIComponent(formattedAddress)}` (opens in new tab, `target="_blank" rel="noopener noreferrer"`).
2. **Assigned badge**: a small green "Asignado a ti" label (order already filtered server-side, but visually confirms it).

- [ ] **Step 5: Create `src/app/driver/history/page.tsx`**

Client component. On mount fetch `GET /api/driver/history` with Bearer token. Render list of ENTREGADO orders with order_number, customer_name, address, total_cents, delivered timestamp. Add "Volver" link to `/driver/orders`. Same mobile-optimized layout as orders page.

- [ ] **Step 6: Add "Historial" nav link to `/driver/orders/page.tsx`**

Add a small nav link `Historial` → `/driver/history` in the top bar next to the logout button.

- [ ] **Step 7: Run build to verify TypeScript**

Run: `npm run build`
Expected: 0 errors

- [ ] **Step 8: Commit**

```bash
git add src/components/staff/AssignDriverModal.tsx \
  src/app/caja/page.tsx \
  src/app/driver/orders/page.tsx \
  src/app/api/driver/history/route.ts \
  src/app/driver/history/page.tsx
git commit -m "feat(corte-7e): driver panel — assign from staff, Maps button, history page"
```

---

### Task 4: GPS Migration and APIs

**Files:**
- Create: `supabase/migrations/20270103000000_driver_locations.sql`
- Create: `src/app/api/driver/locations/route.ts`
- Create: `src/app/api/customer/orders/[id]/tracking/route.ts`
- Create: `tests/unit/api-driver-locations.test.ts`

**Interfaces:**
- Produces:
  - `driver_locations` table: `(id BIGSERIAL PK, driver_id UUID REFERENCES auth.users NOT NULL, order_id BIGINT REFERENCES orders NOT NULL, lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW(), UNIQUE(driver_id, order_id))`.
  - `POST /api/driver/locations` body `{ order_id: number; lat: number; lng: number }` → `{ ok: true }` — DRIVER or ADMIN.
  - `GET /api/customer/orders/[id]/tracking` → `{ lat: number; lng: number; updated_at: string; order_status: string } | null` — authenticated customer (Bearer JWT, verifies `order.customer_id = auth.uid()`).

- [ ] **Step 1: Write failing unit tests**

File: `tests/unit/api-driver-locations.test.ts`

```ts
// POST /api/driver/locations
test('DRIVER posts valid location returns 200', ...)
test('invalid lat (> 90) returns 422', ...)
test('invalid lng (> 180) returns 422', ...)
test('NaN lat returns 422', ...)
test('missing order_id returns 422', ...)
test('order not in EN_REPARTO returns 409', ...)   // order status is LISTO_PARA_ENTREGAR
test('order.driver_id !== auth.userId returns 403', ...)

// GET /api/customer/orders/[id]/tracking
test('customer gets location for own EN_REPARTO order returns 200', ...)
test('customer gets null when order not in EN_REPARTO', ...)
test('customer cannot get tracking for another customer order returns 404', ...)
test('unauthenticated request returns 401', ...)
```

Run: `npx vitest run tests/unit/api-driver-locations.test.ts`
Expected: FAIL

- [ ] **Step 2: Create `supabase/migrations/20270103000000_driver_locations.sql`**

```sql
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
```

- [ ] **Step 3: Create `src/app/api/driver/locations/route.ts`**

`POST(request: NextRequest): Promise<NextResponse>` — DRIVER or ADMIN.

1. Validate `lat` ∈ `[-90, 90]` (finite), `lng` ∈ `[-180, 180]` (finite), `order_id` positive integer — return 422 on failure.
2. Fetch order: must exist, `type = DELIVERY`, `status = EN_REPARTO` — return 409 if not in EN_REPARTO.
3. Verify `order.driver_id = auth.userId` for all roles (DRIVER and ADMIN both) — `driver_id` is always from auth, never from body — return 403 if mismatch.
4. Rate-limit: fetch existing `driver_locations.updated_at` for this order. If `Date.now() - updatedAt < 5000ms` (5 s), return 409 `{ error: 'Too soon' }`.
5. Upsert by `order_id` unique: `.upsert({ driver_id: auth.userId, order_id, lat, lng, updated_at: now }, { onConflict: 'order_id' })`.
6. Return `{ ok: true }`.

Also: when `PATCH /api/driver/orders/[id]/status` sets `ENTREGADO`, **delete `driver_locations` where `order_id = orderId`** after the status update (modify that route in this task).

- [ ] **Step 4: Create `src/app/api/customer/orders/[id]/tracking/route.ts`**

`GET(request, { params })` — authenticated customer (Bearer JWT from supabaseBrowser). Extracts `userId` via `supabase.auth.getUser(token)`. Fetches order: `id = orderId AND customer_id = userId` — if not found, return 404 (do not leak existence). If order status ≠ EN_REPARTO, return `{ location: null, order_status: order.status }`. Otherwise fetch `driver_locations` where `order_id = orderId`. Returns `{ location: { lat, lng, updated_at } | null, order_status }`.

- [ ] **Step 5: Run tests**

Run: `npx vitest run tests/unit/api-driver-locations.test.ts`
Expected: all PASS

Run: `npx vitest run`
Expected: all PASS

- [ ] **Step 6: Run local db reset to verify migration applies**

Run: `npx supabase db reset`
Expected: all 15 migrations apply cleanly, no errors.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/20270103000000_driver_locations.sql \
  src/app/api/driver/locations/route.ts \
  src/app/api/customer/orders/[id]/tracking/route.ts \
  tests/unit/api-driver-locations.test.ts
git commit -m "feat(corte-7f): driver_locations migration + GPS APIs (POST location, GET tracking)"
```

---

### Task 5: GPS UI — Driver Tracking + Customer Map

**Files:**
- Modify: `src/app/driver/orders/page.tsx` (add geolocation watchPosition)
- Create: `src/components/driver/TrackingMap.tsx`
- Create: `src/app/cliente/seguimiento/[orderId]/page.tsx`
- Modify: `src/app/cliente/page.tsx` (add tracking link)
- Modify: `tests/e2e/globalSetup.ts` (second driver + second customer)
- Create: `tests/e2e/gps-tracking.spec.ts`

**Interfaces:**
- Consumes: `POST /api/driver/locations` (Task 4), `GET /api/customer/orders/[id]/tracking` (Task 4), `supabaseBrowser` Realtime for `driver_locations` table (Task 4 migration).
- Produces:
  - `TrackingMap` component props: `{ lat: number; lng: number; staleSince?: string; label?: string }`.
  - Tracking page at `/cliente/seguimiento/[orderId]`.

- [ ] **Step 1: Install Leaflet**

Run: `npm install leaflet @types/leaflet`

- [ ] **Step 2: Copy Leaflet icon assets to `public/leaflet/`**

Copy from `node_modules/leaflet/dist/images/`: `marker-icon.png`, `marker-icon-2x.png`, `marker-shadow.png` to `public/leaflet/`.

Run: `mkdir -p public/leaflet && cp node_modules/leaflet/dist/images/marker-icon*.png node_modules/leaflet/dist/images/marker-shadow.png public/leaflet/`

- [ ] **Step 3: Create `src/components/driver/TrackingMap.tsx`**

Client component (no SSR). Imports `L` from `leaflet`, loads CSS `import 'leaflet/dist/leaflet.css'`. Props: `{ lat: number; lng: number; updatedAt: string | null; label?: string }`.

Renders a `<div ref={mapRef} style={{ height: '300px', width: '100%' }} />`. On mount, initializes `L.map(mapRef.current).setView([lat, lng], 15)`. Adds tile layer: `L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' })`. On unmount: `map.remove()`.

Fix Leaflet icon path using LOCAL files in `public/leaflet/`:
```ts
import L from 'leaflet';
delete (L.Icon.Default.prototype as unknown as Record<string, unknown>)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: '/leaflet/marker-icon-2x.png',
  iconUrl: '/leaflet/marker-icon.png',
  shadowUrl: '/leaflet/marker-shadow.png',
});
```

Adds marker at `[lat, lng]`. On props update: `marker.setLatLng([lat, lng])`, `map.panTo([lat, lng])`. Stale warning: `setInterval` every 5 s checks if `Date.now() - new Date(updatedAt).getTime() > 30_000`, sets `isStale` state. Shows "Ubicación desactualizada — el repartidor puede estar fuera de cobertura" banner in red when stale.

- [ ] **Step 4: Create `src/app/cliente/seguimiento/[orderId]/page.tsx`**

Client component. On mount:
1. Get session (redirect to `/cliente/login` if none).
2. Fetch `GET /api/customer/orders/${orderId}/tracking` → set initial `location` + `orderStatus`.
3. Subscribe to Supabase Realtime `driver_locations` on `order_id=eq.${orderId}` — on INSERT/UPDATE event: update `location` state from payload.
4. Set up polling fallback: `setInterval` every 15 s calls GET /tracking — updates `location` and `orderStatus`, handles Realtime disconnect gracefully.
5. On `orderStatus === 'ENTREGADO'`: unsubscribe Realtime, clear interval, clear location (remove marker), show "Pedido entregado" banner.

Renders `TrackingMap` via `dynamic(() => import('@/components/driver/TrackingMap'), { ssr: false })` only when `location != null`. Shows order status badge, last update time formatted `HH:mm:ss`, stale warning powered by `TrackingMap` interval. "Volver a mi cuenta" link to `/cliente`.

- [ ] **Step 4: Create `src/app/api/customer/current-delivery/route.ts`**

`GET(request: NextRequest)` — authenticated customer (Bearer JWT). Calls `supabase.auth.getUser(token)`. Queries `orders` where `customer_id = userId AND type = DELIVERY AND status IN ('LISTO_PARA_ENTREGAR', 'EN_REPARTO')` ordered by `created_at DESC` limit 1. Returns `{ order: { id: number; order_number: number; status: string; customer_name: string | null } | null }`. Returns 401 if no valid token.

- [ ] **Step 5: Modify `src/app/cliente/page.tsx`**

On mount (alongside existing me + history fetches), also fetch `GET /api/customer/current-delivery`. Store result in `activeDelivery` state. If `activeDelivery?.order` exists and `status === 'EN_REPARTO'`, render a card above the history section:

```tsx
<Link href={`/cliente/seguimiento/${activeDelivery.order.id}`}>
  Seguir pedido #{activeDelivery.order.order_number} en tiempo real →
</Link>
```

Style with `bg-accent/10 border border-accent` card.

- [ ] **Step 7: Modify `src/app/driver/orders/page.tsx` — GPS tracking**

New state: `watchIds: Map<number, number>` (orderId → watchId), `gpsErrors: Map<number, string>`.

**Consent before tracking:** When status updates to EN_REPARTO (button click), show inline confirmation: "¿Compartir tu ubicación para que el cliente pueda seguirte? [Sí, compartir] [No por ahora]". On confirm: start watchPosition. On decline: show "Mantén la app abierta para compartir tu ubicación" info.

**Resume on load:** On initial fetch, for each EN_REPARTO order not in watchIds, show "Reanudar seguimiento" button that starts watchPosition without re-asking consent (order is already in progress).

**watchPosition setup:**
```ts
const startTracking = (orderId: number, token: string) => {
  const id = navigator.geolocation.watchPosition(
    (pos) => {
      // throttle: only POST if 8s since last post
      fetch('/api/driver/locations', { method: 'POST', headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ order_id: orderId, lat: pos.coords.latitude, lng: pos.coords.longitude }) });
    },
    (err) => { setGpsErrors(e => new Map(e).set(orderId, 'GPS no disponible')); },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
  );
  setWatchIds(m => new Map(m).set(orderId, id));
};
```

**Stop tracking:** call `clearWatch` when marking ENTREGADO (before updateStatus), on logout (in handleLogout), and on component unmount.

**Visual indicators:** Per-order card shows "Compartiendo ubicación" green badge when watchId active; red "GPS no disponible" if error.

Note: browser throttles to 8-second effective interval via the server 5-second rate-limit rejection + maximumAge.

- [ ] **Step 7: Add second driver + second customer to `tests/e2e/globalSetup.ts`**

Add `EMAIL_DRIVER2 = 'e2e-driver2@test.cachu'` and `EMAIL_CUSTOMER2 = 'e2e-customer2@test.cachu'`. Create both users, add `DRIVER` staff_role for driver2, sign in both. Store `driver2Token`, `driver2UserId`, `customer2Token`, `customer2UserId` in `AuthState`. Create a second delivery order `9004` assigned to driver2.

- [ ] **Step 8: Create `tests/e2e/gps-tracking.spec.ts`**

```ts
// Driver isolation
test('driver sees only own assigned orders', async ({ request }) => {
  // driver token: should see order 9003 (assigned in globalSetup)
  // driver2 token: should see order 9004 (assigned to driver2)
  // driver token should NOT see order 9004
});

// Customer isolation
test('customer cannot track another customer order', async ({ request }) => {
  // customer2 trying to GET /api/customer/orders/${testDeliveryOrderId}/tracking
  // should return 404 (order belongs to different customer or no customer)
});

// GPS location API
test('driver can POST location for EN_REPARTO order', async ({ request }) => {
  // PATCH order 9003 to EN_REPARTO first
  // POST lat=19.4, lng=-99.1 to /api/driver/locations
  // GET /api/customer/orders/${testDeliveryOrderId}/tracking → has location
});

test('driver cannot POST location for order not in EN_REPARTO', async ({ request }) => {
  // order 9003 in LISTO_PARA_ENTREGAR state → 409
});

// GPS UI with fake geolocation
test('driver orders page shares location when in EN_REPARTO', async ({ browser }) => {
  const context = await browser.newContext({
    geolocation: { latitude: 19.4260, longitude: -99.1332 },
    permissions: ['geolocation'],
  });
  const page = await context.newPage();
  // log in as driver, navigate to /driver/orders
  // expect "Compartiendo ubicación" text visible after clicking Iniciar reparto
});
```

- [ ] **Step 9: Run build**

Run: `npm run build`
Expected: 0 TypeScript errors, Leaflet dynamic import resolves.

- [ ] **Step 10: Run all tests**

Run: `npx vitest run`
Expected: all pass

Run: `npx playwright test tests/e2e/gps-tracking.spec.ts --reporter=line`
Expected: GPS isolation tests pass; UI tests may need local Supabase running.

- [ ] **Step 11: Commit**

```bash
git add src/components/driver/TrackingMap.tsx \
  src/app/cliente/seguimiento/ \
  src/app/api/customer/current-delivery/ \
  src/app/cliente/page.tsx \
  src/app/driver/orders/page.tsx \
  tests/e2e/globalSetup.ts \
  tests/e2e/gps-tracking.spec.ts \
  package.json package-lock.json
git commit -m "feat(corte-7f): GPS tracking — driver location sharing + customer Leaflet map"
```

---

### Task 6: Validation, All Tests, Reports

**Files:**
- Create: `docs/CORTE_7D_REPORT.md`
- Create: `docs/CORTE_7E_REPORT.md`
- Create: `docs/CORTE_7F_REPORT.md`
- Update: `docs/PROGRESS.md`

**Interfaces:**
- Consumes: all previous tasks completed.

- [ ] **Step 1: Confirm migration history and local environment**

```bash
# Verify local Supabase URL to ensure reset targets local only
echo $NEXT_PUBLIC_SUPABASE_URL   # must contain 127.0.0.1 or localhost
# Check migration list vs remote history
npx supabase migration list --linked
# Dry-run pending migrations
npx supabase db push --dry-run
# Reset local only
npx supabase db reset
```

Expected from db reset — all migrations apply in order:
- `20250927120000_add_order_items_notes.sql` ✓ (DO block skips if order_items absent)
- `20260122000000_add_order_items_notes_compat.sql` ✓ (adds notes column after init)
- `20270101000000_add_driver_role.sql` ✓ (DRIVER enum added)
- `20270103000000_driver_locations.sql` ✓ (table + CHECK constraints + RLS + Realtime)

Verify create_order_with_items and finalize_customer_purchase RPCs exist in local db:
```bash
npx supabase db diff --local 2>&1 | grep -E "create_order_with_items|finalize_customer_purchase"
```

- [ ] **Step 2: Run lint + typecheck**

Run: `npm run lint` — expect 0 errors (1 existing warning in kitchen is acceptable).
Run: `npx tsc --noEmit` — expect 0 errors.

- [ ] **Step 3: Run Vitest**

Run: `npx vitest run --reporter=verbose`
Expected: all tests pass (41 existing + new from Tasks 2 and 4).

- [ ] **Step 4: Run Playwright**

Run: `npx playwright test --reporter=line`
Expected: 16 security tests + app-isolation tests + gps-tracking tests all pass (or skip if local Supabase not running — confirm skip count is explained).

- [ ] **Step 5: Run build**

Run: `npm run build`
Expected: clean build, all 4 mode routes present in output.

- [ ] **Step 6: Write reports**

Create `docs/CORTE_7D_REPORT.md`: list files created, Vercel project names, env var table per project.
Create `docs/CORTE_7E_REPORT.md`: list new APIs, UI changes, state machine diagram, test results.
Create `docs/CORTE_7F_REPORT.md`: architecture (driver → POST /locations → Supabase Realtime → customer map), RLS policies, security notes, test results.
Update `docs/PROGRESS.md` with final status.

- [ ] **Step 7: Final commit**

```bash
git add docs/CORTE_7D_REPORT.md docs/CORTE_7E_REPORT.md docs/CORTE_7F_REPORT.md docs/PROGRESS.md
git commit -m "docs(corte-7def): final reports and progress update — all tests green"
```

---

## Review Focus — Tests Added

| Risk | Task | Test |
|---|---|---|
| Driver A sees Driver B's orders | 2 | `api-driver-assignment.test.ts`: `DRIVER token only gets own assigned orders` |
| Customer A queries Customer B's tracking | 4 | `api-driver-locations.test.ts`: `customer cannot get tracking for another customer order` |
| Location stored outside active delivery | 4 | `api-driver-locations.test.ts`: `order not in EN_REPARTO returns 409` |
| Invalid coordinates accepted | 4 | `api-driver-locations.test.ts`: `invalid lat/lng/NaN returns 422` |
| Stale location not flagged | 5 | `TrackingMap` renders stale warning when `updatedAt` > 30 s ago |
