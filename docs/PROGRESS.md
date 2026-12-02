# CACHUBURGER — Cortes Progress Tracker

**Branch:** `feature/v2-security-hardening`
**Last updated:** 2026-12-01 (Corte 7G)

---

## Status Table

| Corte | Description | Status | Date |
|---|---|---|---|
| 6A | Security audit: 17 findings documented, architecture V2 and deployment plan drafted | Done | 2026-11-30 |
| 7A | Staff auth hardening: `staff_roles` table, `getStaffContext`, auth on `/api/payments`, cron guard | Done | 2026-12-01 |
| 7B | Migration fixes: `create_order_with_items` RPC return type, `payment_status` enum sync, E2E suite | Done | 2026-12-01 |
| 7C | 4-mode separation: middleware route isolation, driver routes + API, manifests per mode | Done | 2026-12-01 |
| 7D | Documentation: Vercel 4-project setup guide (`VERCEL_SETUP.md`), progress tracker (`PROGRESS.md`) | Done | 2026-12-01 |
| 7E | Driver panel: assign-driver API, AssignDriverModal in caja, Maps button, driver history page | Done | 2026-12-01 |
| 7F | GPS tracking: `driver_locations` table, POST location API, customer Leaflet map, Realtime + polling | Done | 2026-12-01 |
| 7G | Validación final: lint limpio, driver email persistente en Caja, GPS atómico (RPC), auditoría de seguridad, RELEASE_CHECKLIST | Done | 2026-12-01 |

---

## Corte Detail

### Corte 6A — Security Audit
**Completed** — 2026-11-30

Key deliverables:
- `docs/SECURITY_AUDIT.md` — 17 findings with file paths and line numbers
- `docs/ARCHITECTURE_V2.md` — 4-mode design (customer/kiosk/staff/driver), RLS plan, `staff_roles`
- `docs/DEPLOYMENT_PLAN.md` — 4 Vercel projects, env vars per project
- `docs/DELIVERY_TRACKING_PLAN.md` — GPS tracking, `driver_locations`, Leaflet/OSM plan

### Corte 7A — Staff Auth Hardening
**Completed** — 2026-12-01

Key deliverables:
- `src/lib/staff-auth.ts` — `getStaffContext()`, `ensureStaffRole()`, `StaffAuthError`
- `supabase/migrations/20261130100000_add_staff_roles.sql` — `app_role` enum (`ADMIN`, `COCINA`, `CAJA`), `staff_roles` table
- `supabase/migrations/20261130110000_process_staff_payment.sql` — `process_staff_payment` RPC (atomic, server-side total calculation)
- `src/app/api/payments/route.ts` — now requires `CAJA` or `ADMIN` role
- `src/app/api/cron/cleanup-orders/route.ts` — now validates `CRON_SECRET` header
- `src/hooks/useStaffSession.ts` — session hook calling `GET /api/staff/me`
- Removed falsifiable `x-role` / `x-user-id` header auth

### Corte 7B — Migration Fixes + E2E
**Completed** — 2026-12-01

Key deliverables:
- `supabase/migrations/20261130120000_rls_policies.sql` — RLS on `orders`, `products`, `categories`, `loyalty_accounts`, `payments`, `staff_roles`
- Corrected `create_order_with_items` RPC to return `{ order_id, order_number }`
- `payment_status` enum aligned between DB and application code
- E2E suite passing (all Corte 7A flows covered)

### Corte 7C — 4-Mode Separation
**Completed** — 2026-12-01

Key deliverables:
- `src/lib/app-mode.ts` — pure functions: `isValidMode`, `isAllowedForMode`, `isStaffProtectedPath`, `isDriverProtectedPath`
- `src/middleware.ts` — rewritten with mode isolation + auth redirect gates
- `src/app/driver/` — login page, orders list page, root redirect
- `src/app/api/driver/orders/route.ts` — `GET` requires DRIVER or ADMIN role
- `src/app/api/driver/orders/[id]/status/route.ts` — `PATCH` for EN_REPARTO / ENTREGADO transitions
- `supabase/migrations/20270101000000_add_driver_role.sql` — `DRIVER` role, `driver_id` column on orders
- `src/app/manifest.ts` — 4 independent PWA manifests
- 41 tests passing (27 unit + 8 E2E + prior suite)

### Corte 7D — Documentation
**Completed** — 2026-12-01

Key deliverables:
- `docs/VERCEL_SETUP.md` — 4-project setup guide with env vars, allowed routes per mode, migration requirements, OSM attribution note
- `docs/PROGRESS.md` — this file
- `docs/CORTE_7D_REPORT.md` — corte report

### Corte 7E — Driver Panel Completo
**Completed** — 2026-12-01

Key deliverables:
- `src/app/api/staff/drivers/route.ts` — `GET /api/staff/drivers` (ADMIN/CAJA)
- `src/app/api/orders/[id]/assign-driver/route.ts` — `PATCH` assign/unassign driver (ADMIN/CAJA)
- `src/app/api/driver/history/route.ts` — `GET /api/driver/history` (DRIVER/ADMIN, 30-day)
- `src/components/staff/AssignDriverModal.tsx` — assignment modal in caja
- `src/app/driver/history/page.tsx` — driver delivery history page with logout
- Ownership enforcement in `PATCH /api/driver/orders/[id]/status` (DRIVER scoped to own orders)
- `docs/CORTE_7E_REPORT.md` — corte report

### Corte 7F — GPS Tracking en Tiempo Real
**Completed** — 2026-12-01 · Final: 62 Vitest + 30 Playwright (0 failures)

Key deliverables:
- `supabase/migrations/20270103000000_driver_locations.sql` — `driver_locations` table, RLS, Realtime
- `src/app/api/driver/locations/route.ts` — `POST /api/driver/locations` (upsert, rate-limit 5s)
- `src/app/api/customer/orders/[id]/tracking/route.ts` — `GET` tracking for authenticated customer
- `src/app/api/customer/current-delivery/route.ts` — `GET` active EN_REPARTO delivery for customer
- `src/components/driver/TrackingMap.tsx` — Leaflet map, local icons, OSM attribution, stale warning
- `src/app/cliente/seguimiento/[orderId]/page.tsx` — customer tracking page (Realtime + 15s polling)
- GPS state in `src/app/driver/orders/page.tsx` (watchPosition, consent prompt, indicators)
- `docs/CORTE_7F_REPORT.md` — corte report

### Corte 7G — Validación Final
**Completed** — 2026-12-01 · Final: 62 Vitest + 30 Playwright (0 failures) · lint: 0 errors 0 warnings · tsc: 0 errors · build: PASS · GO ✅

Key deliverables:
- Lint limpio: 0 errores, 0 advertencias (12 warnings previos corregidos; ESLint config actualizado con `argsIgnorePattern: "^_"`)
- Driver email persistente en Caja: `GET /api/orders/today` ahora incluye `driver_id` y `driver_email` por pedido (batch fetch via `auth.admin.getUserById`)
- GPS atómico: `supabase/migrations/20270104000000_upsert_driver_location_rpc.sql` — RPC `upsert_driver_location` con `FOR UPDATE` row lock; `src/app/api/driver/locations/route.ts` actualizado para usar RPC
- Auditoría de seguridad: 0 credenciales en git, RLS correcto en 8 tablas, todas las rutas API con auth enforcement verificado
- `docs/RELEASE_CHECKLIST.md` — procedimiento completo de deploy, migraciones, rotación de credenciales, creación de primer ADMIN y cuenta de Juan como DRIVER, retiro de deployments legacy, procedimiento de rollback

---

## Pending Migrations (not yet applied to production)

| Migration | Corte | Description |
|---|---|---|
| `20261130100000_add_staff_roles.sql` | 7A | `app_role` enum, `staff_roles` table |
| `20261130110000_process_staff_payment.sql` | 7A | `process_staff_payment` RPC |
| `20261130120000_rls_policies.sql` | 7B | RLS policies |
| `20270101000000_add_driver_role.sql` | 7C | `DRIVER` role, `driver_id` on orders |
| `20270103000000_driver_locations.sql` | 7F | `driver_locations` table, RLS, Realtime publication |
| `20270104000000_upsert_driver_location_rpc.sql` | 7G | `upsert_driver_location` RPC (atomic rate-limit + upsert) |
