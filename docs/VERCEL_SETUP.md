# CACHUBURGER — Vercel Project Setup Guide

**Last updated:** 2026-12-01 (Corte 7D)

---

## Overview

Four independent Vercel projects, same repo (`cachu-project`), same Supabase instance.
Each project is deployed from the `main` branch with a different `NEXT_PUBLIC_APP_MODE`
(and server-side `APP_MODE`) environment variable. Route isolation is enforced by the
middleware at `src/middleware.ts`, which uses `isAllowedForMode()` from `src/lib/app-mode.ts`
to return 404 for any path not in the allow-list for that mode.

> **Security note:** The middleware provides UX-level route isolation and authentication
> redirect gates. The actual authorization boundary is enforced inside each API route
> handler (`getStaffContext`, `ensureStaffRole`, etc.) and is independent of the middleware.

---

## Route Isolation — How It Works

`src/middleware.ts` reads `NEXT_PUBLIC_APP_MODE` at module load time and calls
`isAllowedForMode(pathname, appMode)` from `src/lib/app-mode.ts` on every request
matched by the middleware config. Any path not in the allow-list receives a `404 Not Found`
response before the request reaches a page or API route.

Additional gates:

- **Staff mode:** `isStaffProtectedPath()` redirects unauthenticated requests to
  `/staff/login` for protected pages (`/caja`, `/cocina/*`, `/staff/*` except login).
- **Driver mode:** `isDriverProtectedPath()` redirects unauthenticated requests to
  `/driver/login` for all `/driver/*` paths except the login page itself.

---

## Projects

### cachuburger-clientes  (APP_MODE=customer)

- **start_url:** `/cliente`
- **PWA manifest:** name `CACHUBURGER`, short_name `CACHUBURGER`, display `standalone`, theme_color `#111111`
- **Env vars:**
  | Variable | Value |
  |---|---|
  | `NEXT_PUBLIC_APP_MODE` | `customer` |
  | `APP_MODE` | `customer` |
  | `NEXT_PUBLIC_SUPABASE_URL` | `<supabase-project-url>` |
  | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `<anon-key>` |
  | `SUPABASE_SERVICE_ROLE_KEY` | `<service-role-key>` |

- **Allowed routes** (from `isAllowedForMode` — customer):
  - `GET /` — redirects to `/cliente`
  - `/cliente/*` — customer portal pages
  - `/staff/login` — shared Supabase auth page
  - `/api/orders/*` — place and view own orders (Bearer JWT required by handler)
  - `/api/auth/*` — Supabase Auth callbacks

- **Blocked routes** (middleware returns 404):
  - `/caja`, `/cocina/*`, `/kiosco/*`, `/driver/*`, `/ui-kit`
  - `/api/driver/*`, `/api/kiosk/*`

---

### cachuburger-kiosco  (APP_MODE=kiosk)

- **start_url:** `/kiosco`
- **PWA manifest:** name `CACHUBURGER Kiosco`, short_name `Kiosco`, display `fullscreen`, theme_color `#111111`
- **Env vars:**
  | Variable | Value |
  |---|---|
  | `NEXT_PUBLIC_APP_MODE` | `kiosk` |
  | `APP_MODE` | `kiosk` |
  | `NEXT_PUBLIC_SUPABASE_URL` | `<supabase-project-url>` |
  | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `<anon-key>` |
  | `SUPABASE_SERVICE_ROLE_KEY` | `<service-role-key>` |
  | `KIOSK_DEVICE_TOKEN` | `<per-device-secret>` |

- **Allowed routes** (from `isAllowedForMode` — kiosk):
  - `GET /` — redirects to `/kiosco`
  - `/kiosco/*` — POS terminal pages
  - `/api/orders/*` — place orders (DINEIN/TAKEOUT only; server blocks DELIVERY in kiosk mode)
  - `/api/kiosk/*` — kiosk-specific endpoints

- **Blocked routes** (middleware returns 404):
  - `/cliente/*`, `/caja`, `/cocina/*`, `/driver/*`, `/ui-kit`
  - `/api/driver/*`, `/api/auth/*`

---

### cachuburger-staff  (APP_MODE=staff)

- **start_url:** `/caja`
- **PWA manifest:** name `CACHUBURGER Staff`, short_name `Staff`, display `standalone`, theme_color `#1a1a2e`
- **Env vars:**
  | Variable | Value |
  |---|---|
  | `NEXT_PUBLIC_APP_MODE` | `staff` |
  | `APP_MODE` | `staff` |
  | `NEXT_PUBLIC_SUPABASE_URL` | `<supabase-project-url>` |
  | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `<anon-key>` |
  | `SUPABASE_SERVICE_ROLE_KEY` | `<service-role-key>` |
  | `CRON_SECRET` | `<cron-secret>` |

- **Allowed routes** (staff mode allows all paths; auth enforced per handler):
  - `/caja` — cashier view
  - `/cocina/*` — kitchen stations (plancha, freidora, empaquetado)
  - `/staff/*` — staff login and management pages
  - `/api/orders/*` — full order management
  - `/api/payments` — register payments (requires ADMIN or CAJA role)
  - `/api/order-items/*` — update item status
  - `/api/cron/cleanup-orders` — daily cleanup (requires `CRON_SECRET` header)
  - All other routes accessible (middleware is allow-all; each handler enforces its own auth)

- **Cron:** `CRON_SECRET` is set here for the cleanup endpoint, but **do NOT add a crons
  block to `vercel.json`** (crons are disabled per security hardening in Corte 7A — the
  cron must be triggered manually or via an external scheduler if needed).

---

### cachuburger-repartidor  (APP_MODE=driver)

- **start_url:** `/driver/orders`
- **PWA manifest:** name `CACHUBURGER Driver`, short_name `Driver`, display `standalone`, theme_color `#0d4f3c`
- **Env vars:**
  | Variable | Value |
  |---|---|
  | `NEXT_PUBLIC_APP_MODE` | `driver` |
  | `APP_MODE` | `driver` |
  | `NEXT_PUBLIC_SUPABASE_URL` | `<supabase-project-url>` |
  | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `<anon-key>` |
  | `SUPABASE_SERVICE_ROLE_KEY` | `<service-role-key>` |

- **Allowed routes** (from `isAllowedForMode` — driver):
  - `GET /` — redirects to `/driver/orders`
  - `/driver/login` — public login page
  - `/driver/*` — delivery pages (require session; middleware redirects to `/driver/login`)
  - `/api/driver/*` — driver API endpoints (require Bearer JWT with DRIVER or ADMIN role)

- **Blocked routes** (middleware returns 404):
  - `/cliente/*`, `/caja`, `/cocina/*`, `/kiosco/*`, `/ui-kit`
  - `/api/orders/*`, `/api/payments`, `/api/kiosk/*`, `/api/auth/*`

---

## Deployment Procedure

For each of the four projects, follow these steps in order:

1. Create a new project in Vercel and link it to the `cachu-project` repository, `main` branch.
2. Set the Root Directory to the repo root (no subdirectory).
3. Set environment variables per the section above for the target project.
4. **Apply pending migrations before the first deploy** (see Migration Requirements below).
5. Deploy and verify the PWA manifest is served correctly at `/manifest.webmanifest`.
6. Verify that unauthorized routes return 404 (e.g., request `/caja` on the customer project).

> Do NOT add a `crons` block to `vercel.json` for any project. Cron execution is disabled
> per the security hardening in Corte 7A to prevent multiple projects from triggering the
> cleanup simultaneously. If the cleanup cron needs to be re-enabled, it must be added only
> to `cachuburger-staff` and must be guarded by `CRON_SECRET`.

---

## Migration Requirements

All pending migrations must be applied to the Supabase database before the first production
deploy of any V2 project:

```bash
npx supabase db push --linked
```

Migrations introduced in Cortes 7A–7C (in order):

| Migration file | Description |
|---|---|
| `20261130100000_add_staff_roles.sql` | `app_role` enum, `staff_roles` table |
| `20261130110000_process_staff_payment.sql` | `process_staff_payment` RPC |
| `20261130120000_rls_policies.sql` | RLS policies for orders, products, etc. |
| `20270101000000_add_driver_role.sql` | `DRIVER` value in `app_role`, `driver_id` column in `orders` |

These migrations cover the range `20261130100000` through `20270101000000` (~4 migrations
applied in Cortes 7A–7C; additional migrations are expected for Cortes 7E and 7F).

---

## Map Attribution (Leaflet / OpenStreetMap)

Any screen in the driver or customer mode that renders a Leaflet map using OpenStreetMap
tiles **must** display the attribution string:

```
© OpenStreetMap contributors
```

This is a requirement of the OpenStreetMap tile usage policy. The attribution must be
visible on the map (not hidden by CSS). The standard Leaflet `TileLayer` attribution
prop satisfies this requirement when set to the default OSM value.

---

## Security Notes

- `SUPABASE_SERVICE_ROLE_KEY` bypasses all RLS policies. Rotate this key before creating
  the new V2 projects if the existing projects are considered compromised.
- `KIOSK_DEVICE_TOKEN` is a server-side secret; it must never appear in a `NEXT_PUBLIC_*`
  variable.
- `CRON_SECRET` is only relevant for `cachuburger-staff`; do not set it on other projects.
- Staff and driver API routes use `getStaffContext()` / `ensureStaffRole()` from
  `src/lib/staff-auth.ts` for the actual authorization check — the middleware redirect
  gate is a UX convenience only.
