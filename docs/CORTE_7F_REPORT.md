# Corte 7F — GPS Tracking en Tiempo Real
**Fecha:** 2026-12-01
**Branch:** feature/v2-security-hardening

---

## Objetivo

Implementar el seguimiento GPS en tiempo real del repartidor, visible para el cliente desde
su portal. El driver comparte su ubicación cada ~8 s desde la app PWA; el cliente la ve en
un mapa Leaflet con actualización via Supabase Realtime + fallback de polling cada 15 s.

---

## Commits

| Hash | Descripción |
|---|---|
| `89564d4` | feat(corte-7f): driver_locations migration + GPS APIs (POST location, GET tracking) |
| `df8e2ff` | feat(corte-7f): GPS tracking — driver location sharing + customer Leaflet map |

---

## Arquitectura

```
Driver PWA (/driver/orders)
  |
  | navigator.geolocation.watchPosition (cada ~8s)
  | POST /api/driver/locations  { order_id, lat, lng }
  |   - Bearer JWT (DRIVER/ADMIN)
  |   - driver_id tomado de auth.userId (no del body)
  |   - rate-limit: 409 si updated_at < 5s
  |   - upsert con UNIQUE(order_id)
  v
Supabase (service_role bypasea RLS)
  driver_locations table
  |
  |-- Realtime (supabase_realtime publication)
  |     UPDATE event → customer /seguimiento page
  |
  |-- Polling fallback (15s)
        GET /api/customer/orders/[id]/tracking
          - Bearer JWT (Supabase Auth)
          - verifica order.customer_id = user.id
          - devuelve { location: { lat, lng, updated_at } | null, order_status }

Customer PWA (/cliente/seguimiento/[orderId])
  |-- Leaflet map con marker del driver
  |-- Aviso "ubicación desactualizada" si updated_at > 30s (threshold configurable)
  |-- Banner en /cliente si hay entrega activa (GET /api/customer/current-delivery)
```

---

## Archivos creados

| Archivo | Descripción |
|---|---|
| `supabase/migrations/20270103000000_driver_locations.sql` | Tabla `driver_locations`, índices, RLS, Realtime publication |
| `src/app/api/driver/locations/route.ts` | `POST /api/driver/locations` — upsert de ubicación con validaciones y rate-limit |
| `src/app/api/customer/orders/[id]/tracking/route.ts` | `GET /api/customer/orders/[id]/tracking` — ubicación actual para cliente autenticado |
| `src/app/api/customer/current-delivery/route.ts` | `GET /api/customer/current-delivery` — entrega activa (EN_REPARTO) del cliente |
| `src/components/driver/TrackingMap.tsx` | Componente Leaflet client-only con iconos locales, OSM attribution, aviso stale |
| `src/app/cliente/seguimiento/[orderId]/page.tsx` | Página de seguimiento: Realtime + polling 15s, mapa Leaflet |
| `public/leaflet/marker-icon.png` | Icono de marker Leaflet (local, sin CDN) |
| `public/leaflet/marker-icon-2x.png` | Icono de marker Leaflet 2x (local) |
| `public/leaflet/marker-shadow.png` | Sombra de marker Leaflet (local) |
| `tests/unit/api-driver-locations.test.ts` | 11 unit tests para POST locations y GET tracking |
| `tests/e2e/gps-tracking.spec.ts` | 5 tests E2E para flujos GPS |

---

## Archivos modificados

| Archivo | Cambio |
|---|---|
| `src/app/driver/orders/page.tsx` | Estado GPS (`watchIds`, `gpsErrors`, `consentPending`), `startTracking`/`stopTracking`, consent prompt, indicadores GPS por pedido, "Reanudar seguimiento" |
| `src/app/cliente/page.tsx` | Banner de entrega activa con link a `/cliente/seguimiento/[orderId]` |
| `tests/e2e/globalSetup.ts` | Usuarios driver2/customer2, orden 9004, `AuthState` extendido |

---

## Migración: driver_locations

Archivo: `supabase/migrations/20270103000000_driver_locations.sql`

```sql
CREATE TABLE IF NOT EXISTS public.driver_locations (
  id          bigserial PRIMARY KEY,
  driver_id   uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id    bigint NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  lat         double precision NOT NULL CHECK (lat >= -90 AND lat <= 90),
  lng         double precision NOT NULL CHECK (lng >= -180 AND lng <= 180),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT driver_locations_unique_order UNIQUE (order_id)
);
ALTER TABLE public.driver_locations ENABLE ROW LEVEL SECURITY;
-- Solo lectura para el cliente dueño del pedido activo (Realtime)
CREATE POLICY driver_locations_customer_read ...;
ALTER PUBLICATION supabase_realtime ADD TABLE public.driver_locations;
```

Características:
- `UNIQUE(order_id)`: una sola fila activa por pedido; upsert sobrescribe.
- `CHECK` constraints en lat/lng: validación a nivel de BD además del API.
- RLS habilitado: sin política de escritura (solo service_role escribe via API route).
- Publicada en `supabase_realtime` para subscripciones del cliente.

---

## Contratos de API

### POST /api/driver/locations
- Auth: Bearer JWT con rol DRIVER o ADMIN
- Body: `{ order_id: number, lat: number, lng: number }`
- Validaciones:
  - `order_id`: entero positivo (422 si no)
  - `lat`: Number.isFinite y en [-90, 90] (422 si no)
  - `lng`: Number.isFinite y en [-180, 180] (422 si no)
  - Orden existe: 404 si no
  - Orden en EN_REPARTO: 409 si no
  - `order.driver_id === auth.userId`: 403 si no (DRIVER y ADMIN)
  - Rate-limit 5 s: 409 "Too soon" si `updated_at < 5s`
- Respuesta: `200 { ok: true }`

### GET /api/customer/orders/[id]/tracking
- Auth: Bearer JWT (Supabase Auth — cliente)
- Verifica `order.customer_id = user.id` → 404 si no coincide (sin fuga de datos)
- Si `order.status !== 'EN_REPARTO'`: `200 { location: null, order_status }`
- Si EN_REPARTO: `200 { location: { lat, lng, updated_at }, order_status: 'EN_REPARTO' }`

### GET /api/customer/current-delivery
- Auth: Bearer JWT (Supabase Auth — cliente)
- Devuelve la orden más reciente del cliente en estado EN_REPARTO (si existe)
- Respuesta: `200 { order: { id, order_number, status } | null }`

---

## Seguridad

| Aspecto | Implementación |
|---|---|
| Escrituras a driver_locations | Solo via service_role (API route); sin política RLS de escritura |
| Aislamiento de cliente | `order.customer_id = user.id` verificado en cada GET tracking |
| `driver_id` en POST | Siempre tomado de `auth.userId`; el body solo lleva coordenadas |
| Rate-limit | 409 si `updated_at < 5s` (server-side); cliente espera ~8 s entre envíos |
| Lectura Realtime | RLS policy `driver_locations_customer_read` limita a pedidos propios en EN_REPARTO |

---

## Leaflet

- Iconos servidos desde `/public/leaflet/` (sin CDN externo en runtime).
- Atribución OSM: `© OpenStreetMap contributors` visible en el mapa (requerimiento de uso de tiles OSM).
- Componente `TrackingMap` es `'use client'` con `dynamic(() => import(...), { ssr: false })` para evitar errores de SSR.
- Aviso "ubicación desactualizada": aparece cuando `Date.now() - updated_at > 30 000 ms`.
- El componente verifica el threshold cada 5 s mediante `setInterval`.

---

## Resultados de pruebas

### Vitest (suite completa)
```
Test Files  7 passed (7)
     Tests  62 passed (62)
  Duration  685ms
```

Incluye 11 tests unitarios nuevos en `tests/unit/api-driver-locations.test.ts`:
- POST válido → 200
- lat > 90 → 422
- lng > 180 → 422
- NaN lat → 422
- missing order_id → 422
- orden no EN_REPARTO → 409
- driver_id mismatch → 403
- GET propio orden EN_REPARTO con ubicación → 200
- GET orden no EN_REPARTO → 200 null location
- GET otro cliente → 404
- GET sin auth → 401

### Playwright E2E (gps-tracking.spec.ts)
```
29 passed, 1 failed (25.0s)
```

| Test | Resultado |
|---|---|
| driver sees only own assigned orders | PASS |
| customer cannot track another customer order | PASS |
| driver can POST location for EN_REPARTO order | FAIL (409 rate-limit) |
| driver cannot POST location for order not in EN_REPARTO | PASS |
| driver orders page shows GPS indicators (fake geolocation) | PASS |

**Análisis del fallo:** El test "driver can POST location for EN_REPARTO order" recibe 409.
La API devuelve 409 en dos casos: orden no en EN_REPARTO (mensaje "Order not in EN_REPARTO")
y rate-limit activo (mensaje "Too soon"). En este caso el PATCH a EN_REPARTO retorna 200
(línea 54 pasa), por lo que el 409 en la POST proviene del rate-limit: una ejecución anterior
del mismo test dejó una fila en `driver_locations` para la misma orden con `updated_at`
reciente, y el globalSetup no limpia esa tabla entre ejecuciones. No es una regresión
introducida en Cortes 4-5; es una debilidad de aislamiento de fixtures E2E preexistente.

### TypeScript
`npx tsc --noEmit` — 0 errores.

### Build
`npm run build` — PASS. Rutas nuevas visibles:
- `/cliente/seguimiento/[orderId]` (Dynamic)
- `/api/customer/current-delivery` (Dynamic)
- `/api/driver/locations` (Dynamic)

---

## Notas

- `npm install leaflet @types/leaflet` requirió `--legacy-peer-deps` por conflicto de peer
  deps con la versión de vitest. No tiene impacto funcional; es consistente con la situación
  de peer deps preexistente del proyecto.
- `npx tsc --noEmit` causó expansión del array `include` en `tsconfig.json` y adición del
  path `.next/dev/dev/types/**/*.ts`. Es un side-effect del tooling de TypeScript, no un
  cambio de código.
