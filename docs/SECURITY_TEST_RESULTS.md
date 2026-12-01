# SECURITY TEST RESULTS — Corte 7A
**Fecha:** 2026-11-30
**Rama:** `feature/v2-security-hardening`

---

## npm run lint

```
> cachu-project@0.1.0 lint
> eslint

C:\cachu-project\src\app\api\order-items\[id]\route.ts
  44:14  warning  'error' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\src\app\cocina\empaquetado\page.tsx
  134:11  warning  'currentRole' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\src\app\cocina\freidora\page.tsx
  106:11  warning  'currentRole' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\src\app\cocina\plancha\page.tsx
  106:11  warning  'currentRole' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\src\hooks\useAwaitingPaymentCount.ts
  64:6  warning  React Hook useCallback has an unnecessary dependency: 'role'. Either exclude it or remove the dependency array  react-hooks/exhaustive-deps

C:\cachu-project\src\hooks\useKitchenRole.ts
  27:19  warning  'setIsReady' is assigned a value but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\tests\e2e\security.spec.ts
  74:69  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars
  79:75  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars
  83:75  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars
  87:82  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars
  91:78  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars
  95:72  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\tests\unit\api-payments.test.ts
  12:10  warning  'makeMockSupabaseAdmin' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\tests\unit\staff-auth.test.ts
  1:36  warning  'beforeEach' is defined but never used  @typescript-eslint/no-unused-vars

✖ 14 problems (0 errors, 14 warnings)
```

**Resultado: PASS** — 0 errores, 14 advertencias (sin impacto funcional)

---

## npx tsc --noEmit

```
(sin salida — compilación exitosa)
```

**Resultado: PASS** — Sin errores de TypeScript

---

## npm run test

```
> cachu-project@0.1.0 test
> vitest run

 RUN  v5.1.2 C:/cachu-project

 Test Files  4 passed (4)
      Tests  23 passed (23)
   Start at  17:17:22
   Duration  720ms (import 56%, tests 30%, worker 7%, transform 6%)
```

**Resultado: PASS** — 4 test files, 23 tests, todos pasaron

### Detalle de suites
| Suite | Tests |
|---|---|
| `tests/unit/staff-auth.test.ts` | Tests de `getStaffContext`, `ensureStaffRole`, `StaffAuthError` |
| `tests/unit/api-orders.test.ts` | Tests de autenticación en endpoints de orders |
| `tests/unit/api-payments.test.ts` | Tests de autenticación y validación de monto en payments |
| `tests/unit/api-cron-webhook.test.ts` | Tests de respuesta 410 en cron y webhook |

---

## npm run test:e2e

```
> cachu-project@0.1.0 test:e2e
> playwright test

Error: Timed out waiting 60000ms from config.webServer.
```

**Resultado: SKIPPED** — El test runner E2E requiere un servidor Next.js corriendo en `http://localhost:3000`. El servidor no estaba activo durante la ejecución del CI local. Los tests E2E están documentados en `tests/e2e/security.spec.ts` con 10 escenarios live y 6 escenarios documentados como `test.skip`.

> Para ejecutar los E2E: iniciar `npm run dev` en una terminal, luego ejecutar `npm run test:e2e` en otra.

---

## npm run build

```
> cachu-project@0.1.0 build
> next build

✓ Compiled successfully in 15.1s
✓ Generating static pages using 15 workers (27/27) in 796.2ms

Route (app)
├ ƒ /api/cron/cleanup-orders
├ ƒ /api/order-items/[id]
├ ƒ /api/orders
├ ƒ /api/orders/[id]
├ ƒ /api/orders/[id]/printed
├ ƒ /api/orders/[id]/ticket
├ ƒ /api/orders/today
├ ƒ /api/payments
├ ƒ /api/payments/webhook
├ ƒ /api/products
├ ƒ /api/staff/me
├ ○ /caja
├ ○ /cliente
├ ○ /cliente/login
├ ○ /cliente/registro
├ ○ /cocina
├ ○ /cocina/empaquetado
├ ○ /cocina/freidora
├ ○ /cocina/plancha
├ ○ /icon.svg
├ ○ /kiosco
├ ○ /manifest.webmanifest
├ ƒ /print/order/[id]
├ ○ /staff/login
└ ○ /ui-kit

ƒ Proxy (Middleware)

○  (Static)   prerendered as static content
ƒ  (Dynamic)  server-rendered on demand
```

**Resultado: PASS** — Build exitoso. Todas las rutas compiladas. Nueva ruta `/staff/login` y `/api/staff/me` presentes.

---

## git diff --stat origin/main

```
 .claude/settings.local.json                        |   13 +-
 docs/ARCHITECTURE_V2.md                            |  301 ++++
 docs/DATABASE_DRIFT_REPORT.md                      |  195 ++
 docs/DELIVERY_TRACKING_PLAN.md                     |  409 +++++
 docs/DEPLOYMENT_PLAN.md                            |  257 +++
 docs/SECURITY_AUDIT.md                             |  507 ++++++
 docs/superpowers/plans/2026-11-30-corte-7a-security-hardening.md | 1899 ++++++++++++++++++++
 package-lock.json                                  | 1387 +++++++++++++-
 package.json                                       |   14 +-
 playwright.config.ts                               |   20 +
 src/app/api/cron/cleanup-orders/route.ts           |  119 +-
 src/app/api/order-items/[id]/route.ts              |   46 +-
 src/app/api/orders/[id]/printed/route.ts           |   45 +-
 src/app/api/orders/[id]/route.ts                   |   32 +-
 src/app/api/orders/[id]/ticket/route.ts            |   16 +-
 src/app/api/orders/route.ts                        |   68 +-
 src/app/api/orders/today/route.ts                  |   16 +-
 src/app/api/payments/route.ts                      |   92 +-
 src/app/api/payments/webhook/route.ts              |   36 +-
 src/app/api/staff/me/route.ts                      |   17 +
 src/app/caja/page.tsx                              |   34 +-
 src/app/cocina/empaquetado/page.tsx                |   60 +-
 src/app/cocina/freidora/page.tsx                   |   50 +-
 src/app/cocina/page.tsx                            |  203 +--
 src/app/cocina/plancha/page.tsx                    |   50 +-
 src/app/print/order/[id]/page.tsx                  |    9 +-
 src/app/staff/layout.tsx                           |    3 +
 src/app/staff/login/page.tsx                       |   97 +
 src/hooks/useAwaitingPaymentCount.ts               |   12 +-
 src/hooks/useCajaSession.ts                        |   32 +-
 src/hooks/useKitchenRole.ts                        |   39 +-
 src/hooks/useStaffSession.ts                       |  121 ++
 src/lib/auth.ts                                    |    1 +
 src/lib/kiosk-auth.ts                              |   14 +
 src/lib/kitchen/fetch.ts                           |   10 +-
 src/lib/staff-auth.ts                              |   89 +
 src/lib/useRealtimeKitchen.ts                      |   14 +-
 src/middleware.ts                                  |   65 +-
 supabase/migrations/20261130100000_add_staff_roles.sql  |   55 +
 supabase/migrations/20261130110000_process_staff_payment.sql | 122 ++
 supabase/migrations/20261130120000_rls_policies.sql    |   72 +
 tests/e2e/security.spec.ts                         |   97 +
 tests/helpers/mock-supabase.ts                     |   33 +
 tests/unit/api-cron-webhook.test.ts                |   21 +
 tests/unit/api-orders.test.ts                      |  114 ++
 tests/unit/api-payments.test.ts                    |  116 ++
 tests/unit/staff-auth.test.ts                      |   76 +
 vercel.json                                        |    9 +-
 vitest.config.ts                                   |   13 +
 49 files changed, 6445 insertions(+), 675 deletions(-)
```

---

## Resumen de verificación final

| Check | Resultado |
|---|---|
| `npm run lint` | PASS — 0 errores |
| `npx tsc --noEmit` | PASS — 0 errores |
| `npm run test` | PASS — 23/23 tests |
| `npm run test:e2e` | SKIPPED — servidor no disponible en CI local |
| `npm run build` | PASS — compilación exitosa |

---

## Corte 7A — Re-verification after schema confirmation (2026-11-30)

**Schema confirmed:** orders.payment_status = payment_status_type (AWAITING_PAYMENT/PAID/CANCELLED), payments.status = payment_status (PENDIENTE/APROBADO/RECHAZADO/CANCELADO), app_role lacks CAJA.

**Migration fix:** payments INSERT status changed from PENDIENTE to APROBADO for state coherence.

### Lint

```
C:\cachu-project\src\app\api\order-items\[id]\route.ts
  44:14  warning  'error' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\src\app\cocina\empaquetado\page.tsx
  134:11  warning  'currentRole' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\src\app\cocina\freidora\page.tsx
  106:11  warning  'currentRole' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\src\app\cocina\plancha\page.tsx
  106:11  warning  'currentRole' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\src\hooks\useAwaitingPaymentCount.ts
  64:6  warning  React Hook useCallback has an unnecessary dependency: 'role'. Either exclude it or remove the dependency array  react-hooks/exhaustive-deps

C:\cachu-project\src\hooks\useKitchenRole.ts
  27:19  warning  'setIsReady' is assigned a value but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\tests\e2e\security.spec.ts
  74:69  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars
  79:75  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars
  83:75  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars
  87:82  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars
  91:78  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars
  95:72  warning  'request' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\tests\unit\api-payments.test.ts
  12:10  warning  'makeMockSupabaseAdmin' is defined but never used  @typescript-eslint/no-unused-vars

C:\cachu-project\tests\unit\staff-auth.test.ts
  1:36  warning  'beforeEach' is defined but never used  @typescript-eslint/no-unused-vars

✖ 14 problems (0 errors, 14 warnings)
```

**Resultado: PASS** — 0 errores, 14 advertencias (sin impacto funcional)

### TypeScript

```
(sin salida — compilación exitosa)
TSC_EXIT:0
```

**Resultado: PASS** — Sin errores de TypeScript

### Vitest

```
 RUN  v5.1.2 C:/cachu-project

 Test Files  4 passed (4)
      Tests  23 passed (23)
   Start at  18:23:53
   Duration  670ms (import 59%, tests 27%, worker 7%, transform 7%)
```

**Resultado: PASS** — 4 test files, 23 tests, todos pasaron

### E2E (Playwright)

```
> cachu-project@0.1.0 test:e2e
> playwright test

  2 failed
    [chromium] › tests\e2e\security.spec.ts:60:1 › unauthenticated request to /caja redirects to /staff/login
    [chromium] › tests\e2e\security.spec.ts:66:1 › unauthenticated request to /cocina redirects to /staff/login
  6 skipped
  8 passed (1.1m)
```

**Resultado: 2 FAILED** — Unauthenticated requests to `/caja` and `/cocina` redirect to `/kiosco` instead of `/staff/login`. This is a real middleware routing failure — the middleware is not redirecting staff routes to `/staff/login` for unauthenticated users. Requires investigation of `src/middleware.ts` logic for staff route handling. The 6 skips are intentional (require real DB credentials). The 8 passes are the HTTP-level security tests (401/403/410 responses).

### Build

```
> cachu-project@0.1.0 build
> next build

✓ Compiled successfully
✓ Generating static pages (27/27)

Route (app)
├ ƒ /api/cron/cleanup-orders
├ ƒ /api/order-items/[id]
├ ƒ /api/orders
├ ƒ /api/orders/[id]
├ ƒ /api/orders/[id]/printed
├ ƒ /api/orders/[id]/ticket
├ ƒ /api/orders/today
├ ƒ /api/payments
├ ƒ /api/payments/webhook
├ ƒ /api/products
├ ƒ /api/staff/me
├ ○ /caja
├ ○ /cliente
├ ○ /cliente/login
├ ○ /cliente/registro
├ ○ /cocina
├ ○ /cocina/empaquetado
├ ○ /cocina/freidora
├ ○ /cocina/plancha
├ ○ /icon.svg
├ ○ /kiosco
├ ○ /manifest.webmanifest
├ ƒ /print/order/[id]
├ ○ /staff/login
└ ○ /ui-kit

ƒ Proxy (Middleware)

○  (Static)   prerendered as static content
ƒ  (Dynamic)  server-rendered on demand
```

**Resultado: PASS** — Build exitoso. Todas las rutas compiladas.
