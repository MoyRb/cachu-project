# CACHUBURGER — Cortes Progress Tracker

**Branch:** `feature/v2-security-hardening`
**Last updated:** 2026-12-01 (Corte 7D)

---

## Status Table

| Corte | Description | Status | Date |
|---|---|---|---|
| 6A | Security audit: 17 findings documented, architecture V2 and deployment plan drafted | Done | 2026-11-30 |
| 7A | Staff auth hardening: `staff_roles` table, `getStaffContext`, auth on `/api/payments`, cron guard | Done | 2026-12-01 |
| 7B | Migration fixes: `create_order_with_items` RPC return type, `payment_status` enum sync, E2E suite | Done | 2026-12-01 |
| 7C | 4-mode separation: middleware route isolation, driver routes + API, manifests per mode | Done | 2026-12-01 |
| 7D | Documentation: Vercel 4-project setup guide (`VERCEL_SETUP.md`), progress tracker (`PROGRESS.md`) | In Progress | 2026-12-01 |
| 7E | Vercel project creation: `cachuburger-staff` live deploy, env vars, staging validation | Pending | — |
| 7F | Remaining project deploys: `cachuburger-clientes`, `cachuburger-kiosco`, `cachuburger-repartidor` | Pending | — |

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
**In Progress** — 2026-12-01

Key deliverables:
- `docs/VERCEL_SETUP.md` — 4-project setup guide with env vars, allowed routes per mode, migration requirements, OSM attribution note
- `docs/PROGRESS.md` — this file

### Corte 7E — cachuburger-staff Live Deploy
**Pending**

Planned:
- Create `cachuburger-staff` Vercel project
- Set env vars: `APP_MODE=staff`, `NEXT_PUBLIC_APP_MODE=staff`, Supabase keys, `CRON_SECRET`
- Apply all pending migrations via `npx supabase db push --linked`
- Validate staff login, kitchen routes, and payments flow in staging

### Corte 7F — Remaining Project Deploys
**Pending**

Planned:
- Create `cachuburger-clientes`, `cachuburger-kiosco`, `cachuburger-repartidor` Vercel projects
- Set env vars per `docs/VERCEL_SETUP.md`
- Validate route isolation per project (unauthorized routes return 404)
- Validate PWA install flow for each project
- Migrate customer traffic from legacy `cachu-project` deployments

---

## Pending Migrations (not yet applied to production)

| Migration | Corte | Description |
|---|---|---|
| `20261130100000_add_staff_roles.sql` | 7A | `app_role` enum, `staff_roles` table |
| `20261130110000_process_staff_payment.sql` | 7A | `process_staff_payment` RPC |
| `20261130120000_rls_policies.sql` | 7B | RLS policies |
| `20270101000000_add_driver_role.sql` | 7C | `DRIVER` role, `driver_id` on orders |
