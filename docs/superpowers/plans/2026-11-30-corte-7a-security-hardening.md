# CACHUBURGER Corte 7A — Security Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate all CRITICAL and HIGH security vulnerabilities — disable the destructive cron, disable the unsigned webhook, replace header-based staff auth with server-verified JWT sessions — while preserving every existing feature.

**Architecture:** Four containment tasks (branch, disable cron, disable webhook, lint+test-infra) deliver safe foundations; then a migration + server library establish the auth contract; then every endpoint and every frontend component migrates to that contract in dependency order; RLS policies and E2E tests close the perimeter; six docs record the state.

**Tech Stack:** Next.js 16, Supabase JS v2, Supabase Auth (email+password), Vitest 2, Playwright 1.x, TypeScript 5, Node 22

**Spec:** `docs/SECURITY_AUDIT.md`, `docs/ARCHITECTURE_V2.md` — both travel with this plan; executors read all three.

## Global Constraints

- Branch: `feature/v2-security-hardening` — never push to `main`
- No DB push to production; all migrations are local SQL files only
- No destructive tests against production
- No hardcoded credentials, PINs, or secrets in code or tests
- `NEXT_PUBLIC_KITCHEN_PIN_*` env vars must be removed (not defaulted)
- Staff `role` must come from `staff_roles` table via verified JWT — never from request headers, body, or localStorage
- `customer_id` always from verified JWT, never from request body
- Payment amount must match `orders.total_cents` from DB, never from request body
- Keep all existing customer auth (`@clientes.cachu.invalid`) untouched
- Bootstrap of first admin account: Supabase Dashboard only (Option C) — no setup endpoint
- `CAJA` is a valid role if it doesn't break FK constraints on `app_role` enum
- Vitest tests run with `npm run test`; Playwright with `npm run test:e2e`
- Fix lint error in `src/hooks/useKitchenRole.ts:23` as part of Task 3
- Rate limiting for auth attempts: rely on Supabase Auth's built-in rate limiting on `signInWithPassword` (enforced at the Supabase infrastructure level, not in application code); document this in STAFF_AUTH_GUIDE.md

### Corte 7A Corrections (applied 2026-11-30)

**Kiosk security:**
- Anonymous requests MUST NOT modify any order. Kiosk endpoints validate a `KIOSK_DEVICE_TOKEN` on the server (`process.env.KIOSK_DEVICE_TOKEN`, never `NEXT_PUBLIC_*`). Absence of token is NOT proof the request comes from the kiosk.
- Create `src/lib/kiosk-auth.ts` exposing `validateKioskRequest(request: NextRequest): boolean` that checks `x-kiosk-token` header against `process.env.KIOSK_DEVICE_TOKEN`. Returns false if env var not set.
- `PATCH /api/orders/[id]/printed?type=customer`: requires either staff JWT OR valid kiosk token AND order `customer_id IS NULL`
- `PATCH /api/orders/[id]/printed?type=packaging`: always requires staff JWT
- Reprint from Caja: requires staff JWT (ADMIN or CAJA). No anonymous reprint.

**Payment integrity (`process_staff_payment`):**
- Reject orders with status `AWAITING_PAYMENT` check: use real production enum values (may differ from local migration). The function must compare against the actual value in the DB.
- Also reject: orders already PAID, CANCELLED, or any terminal state — not only `<> 'AWAITING_PAYMENT'`
- Validate `p_method IS NOT NULL AND p_method <> ''`
- `finalize_customer_purchase` errors must NOT be silenced — surface them in the response as a warning field: `'finalize_warning': SQLERRM`. The outer transaction still commits but the caller sees the warning.
- Explicitly restrict EXECUTE on ALL public RPCs including `create_order_with_items` and `finalize_customer_purchase`
- Prices and subtotals must come from the server (DB), not be accepted from the request body

**Auth and sessions:**
- Use `@supabase/ssr` for server-side session validation in middleware and API routes where cookies are involved
- Middleware must not cause redirect loops: `/staff/login` itself is never redirected; customer routes (`/cliente/*`, `/kiosco`) are never redirected to staff login
- Show only authorized stations per employee (role-based routing in cocina landing)
- UUID compatibility: `auth.users.id` (uuid) vs `public.users.id` (integer) are different — never use public.users.id in new code

**RLS:**
- Inspect existing RLS policies before adding new ones (use SQL queries; MCP not available in this session)
- `ENABLE ROW LEVEL SECURITY` is idempotent — safe to run if already enabled
- Do NOT disable RLS to fix Realtime issues

**Tests:**
- Skipped tests are BLOCKED (require external resource), not passing — count them separately
- `makeMockSupabaseAdmin` default: when `authUser` override is not provided, default to `{ id: 'uuid-staff-1' }` ONLY if no `authError` is set. If `authError` is set, `user` must be `null`
- Concurrency tests (RF-2) must reflect that the mock produces deterministic sequential behavior — document that real concurrency is only testable against a live DB
- Do NOT count test.skip items as evidence of passing tests in SECURITY_TEST_RESULTS.md

**MCP status:**
- Supabase MCP tool (`supabase-cachu`) is NOT available as a tool in this session. All schema inspection is manual via SQL Editor. DATABASE_DRIFT_REPORT.md contains the SQL queries to run.

**Rollback:**
- Rollback procedure must not reactivate the destructive cron, unsigned webhook, or header-based auth
- Never propose table or column drops as rollback steps

## Review Focus

1. **Expired/revoked staff JWT re-used** — `getStaffContext` must call `supabase.auth.getUser(token)` on every request (not just decode locally); if the user's `staff_roles.is_active` is false the call must return 403 even with a valid JWT. → Task 5 adds test `it rejects an inactive staff member with valid token`.
2. **Race condition on duplicate payment** — two concurrent `POST /api/payments` for the same order_id; `process_staff_payment` must guard with `SELECT … FOR UPDATE` and return an error if `payment_status != 'AWAITING_PAYMENT'`. → Task 8 adds test `it returns 409 when order is already PAID`.
3. **Kiosk prints ticket for someone else's order** — `PATCH /api/orders/[id]/printed` with `type=customer` has no ownership check; any order_id returns 200 today. → Task 7 adds test `it allows kiosk to mark any order printed (expected behavior — no customer_id on kiosk orders)` with documentation that this is intentional for anonymous kiosk flow.
4. **Staff logs out but Supabase session cookie persists on shared device** — `signOut` must call `supabaseBrowser.auth.signOut()` which clears the Supabase token from localStorage; middleware must check the absence of the session cookie to redirect. → Task 9 adds test `it redirects to /staff/login after signOut`.
5. **`delivery_fee_cents` injection in STAFF and KIOSK modes** — currently accepted from request body unchecked (HIGH-3). Task 8 adds server-side cap: if `delivery_fee_cents` is provided and exceeds a reasonable threshold (or the order total check catches it), reject. → added as assertion in Task 8 payment validation test.

---

## File Structure

### New files
| Path | Responsibility |
|---|---|
| `src/lib/staff-auth.ts` | `getStaffContext`, `ensureStaffRole`, `StaffAuthError`, `extractBearerToken` |
| `src/hooks/useStaffSession.ts` | React hook: Supabase auth session → `StaffSession` |
| `src/app/staff/login/page.tsx` | Staff login form (email + password) |
| `src/app/staff/layout.tsx` | Minimal layout wrapper for staff login |
| `supabase/migrations/20261130100000_add_staff_roles.sql` | `app_role` CAJA value, `staff_roles` table, `orders.paid_by` column |
| `supabase/migrations/20261130110000_process_staff_payment.sql` | `process_staff_payment` RPC |
| `supabase/migrations/20261130120000_rls_policies.sql` | RLS enable + policies |
| `vitest.config.ts` | Vitest config |
| `playwright.config.ts` | Playwright config |
| `tests/unit/staff-auth.test.ts` | Unit tests for `getStaffContext` |
| `tests/unit/api-orders.test.ts` | Unit tests for orders endpoints |
| `tests/unit/api-payments.test.ts` | Unit tests for payments endpoint |
| `tests/unit/api-cron-webhook.test.ts` | Unit tests for disabled endpoints |
| `tests/e2e/security.spec.ts` | Playwright E2E security scenarios |
| `tests/helpers/mock-supabase.ts` | Shared mock factory for Supabase admin client |
| `docs/SECURITY_HARDENING_REPORT.md` | Vulnerabilities fixed / pending |
| `docs/DATABASE_DRIFT_REPORT.md` | Schema diff + SQL inspection queries |
| `docs/STAFF_AUTH_GUIDE.md` | Bootstrap + operations guide |
| `docs/SECURITY_TEST_RESULTS.md` | Test run output |
| `docs/PRODUCTION_CONTAINMENT_PLAN.md` | Rollout + rollback procedure |
| `docs/PROGRESS.md` | Corte 7A status |

### Modified files
| Path | Change |
|---|---|
| `vercel.json` | Remove `crons` block entirely |
| `src/app/api/cron/cleanup-orders/route.ts` | Return 410 Gone, document archival strategy |
| `src/app/api/payments/webhook/route.ts` | Return 410 Gone |
| `src/lib/kitchen/fetch.ts` | Accept `{ accessToken: string }` instead of `{ role, userId }` |
| `src/lib/useRealtimeKitchen.ts` | Accept `accessToken` instead of `userId` in options and `OrdersFetcher` params |
| `src/hooks/useAwaitingPaymentCount.ts` | Accept `accessToken` instead of `userId` |
| `src/hooks/useKitchenRole.ts` | Fix lint error (remove setState in effect body) |
| `src/hooks/useCajaSession.ts` | Delegate to `useStaffSession` |
| `src/app/api/orders/route.ts` | `getAuthContext` → `getStaffContext`; keep kiosk/customer paths unchanged |
| `src/app/api/orders/[id]/route.ts` | `getAuthContext` → `getStaffContext` |
| `src/app/api/orders/[id]/ticket/route.ts` | `getAuthContext` → `getStaffContext` |
| `src/app/api/orders/[id]/printed/route.ts` | Staff path → `getStaffContext`; kiosk path → `validateKioskRequest` + `customer_id IS NULL` check |
| `src/lib/kiosk-auth.ts` | `validateKioskRequest(request)` checking `x-kiosk-token` header vs `KIOSK_DEVICE_TOKEN` env |
| `src/app/api/orders/today/route.ts` | `getAuthContext` → `getStaffContext` |
| `src/app/api/order-items/[id]/route.ts` | Inline header reading → `getStaffContext` |
| `src/app/api/payments/route.ts` | Add `getStaffContext`, amount validation, duplicate check, call `process_staff_payment` |
| `src/app/cocina/page.tsx` | Remove PIN modal; redirect to `/staff/login` if no session |
| `src/app/cocina/plancha/page.tsx` | `useKitchenRole` → `useStaffSession`; pass `accessToken` |
| `src/app/cocina/freidora/page.tsx` | Same as plancha |
| `src/app/cocina/empaquetado/page.tsx` | Same as plancha |
| `src/app/caja/page.tsx` | `useCajaSession` → `useStaffSession`; pass `accessToken` |
| `src/middleware.ts` | Protect `/staff/*`, `/caja`, `/cocina/*` by checking Supabase session cookie |
| `src/lib/auth.ts` | Add `@deprecated` JSDoc; keep exported for reference during migration |
| `package.json` | Add `vitest`, `@vitest/coverage-v8`, `playwright`, `@playwright/test` |
| `docs/ARCHITECTURE_V2.md` | Update §3.3 with actual implementation decisions |

---

### Task 1: Git Branch + DB Inspection SQL

**Files:**
- Create: `docs/DATABASE_DRIFT_REPORT.md` (skeleton with SQL queries)

**Interfaces:**
- Produces: branch `feature/v2-security-hardening` checked out locally; SQL queries ready to paste in Supabase SQL editor

- [ ] **Step 1: Create branch**

```bash
git checkout -b feature/v2-security-hardening
```

- [ ] **Step 2: Verify branch**

Run: `git branch --show-current`
Expected: `feature/v2-security-hardening`

- [ ] **Step 3: Create `docs/DATABASE_DRIFT_REPORT.md`**

Write the file. First section is "SQL Inspection Queries" with these exact queries (to be pasted in Supabase SQL editor by a human):

```sql
-- 1. All tables and columns
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position;

-- 2. All enums and their values
SELECT t.typname AS enum_type, e.enumlabel AS enum_value
FROM pg_type t JOIN pg_enum e ON t.oid = e.enumtypid
ORDER BY t.typname, e.enumsortorder;

-- 3. RLS status per table
SELECT schemaname, tablename, rowsecurity, forcerowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 4. Existing RLS policies
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename;

-- 5. RPC functions and security
SELECT p.proname, p.prosecdef,
       pg_get_function_arguments(p.oid) AS args,
       pg_get_function_result(p.oid) AS returns
FROM pg_proc p
JOIN pg_namespace n ON p.pronamespace = n.oid
WHERE n.nspname = 'public'
ORDER BY p.proname;

-- 6. EXECUTE grants on functions
SELECT routine_name, grantee, privilege_type
FROM information_schema.role_routine_grants
WHERE routine_schema = 'public'
ORDER BY routine_name;

-- 7. Table-level grants
SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
ORDER BY table_name, grantee;

-- 8. Triggers
SELECT trigger_name, event_manipulation, event_object_table, action_statement
FROM information_schema.triggers
WHERE trigger_schema = 'public'
ORDER BY event_object_table;

-- 9. Foreign keys
SELECT tc.table_name, kcu.column_name, ccu.table_name AS foreign_table,
       ccu.column_name AS foreign_column
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
JOIN information_schema.referential_constraints rc ON tc.constraint_name = rc.constraint_name
JOIN information_schema.key_column_usage ccu ON rc.unique_constraint_name = ccu.constraint_name
WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
ORDER BY tc.table_name;

-- 10. Realtime publications
SELECT pubname, puballtables, pubinsert, pubupdate, pubdelete
FROM pg_publication;
SELECT schemaname, tablename FROM pg_publication_tables ORDER BY tablename;

-- 11. Applied migrations (Supabase migration history)
SELECT version, name, executed_at
FROM supabase_migrations.schema_migrations
ORDER BY executed_at;

-- 12. Real signature of create_order_with_items
SELECT pg_get_functiondef(oid)
FROM pg_proc
WHERE proname = 'create_order_with_items';

-- 13. Real signature of finalize_customer_purchase
SELECT pg_get_functiondef(oid)
FROM pg_proc
WHERE proname = 'finalize_customer_purchase';

-- 14. payment_status enum values (critical drift check)
SELECT e.enumlabel
FROM pg_type t JOIN pg_enum e ON t.oid = e.enumtypid
WHERE t.typname = 'payment_status'
ORDER BY e.enumsortorder;

-- 15. app_role enum values
SELECT e.enumlabel
FROM pg_type t JOIN pg_enum e ON t.oid = e.enumtypid
WHERE t.typname = 'app_role'
ORDER BY e.enumsortorder;
```

Second section is "Inferred Drifts from Code Analysis" listing the diffs found during Corte 6A:
- `create_order_with_items` local migration returns `bigint`; API expects `{order_id, order_number}` object
- `payment_status` local enum: `PENDIENTE/APROBADO/RECHAZADO/CANCELADO`; code uses `AWAITING_PAYMENT/PAID/CANCELLED`
- `orders.paid_by` exists in TypeScript type but absent from migrations
- Two duplicate init files: `init_schema.sql` (no timestamp) and `20260121231036_init_schema.sql`
- No RLS policies found in any migration

- [ ] **Step 4: Commit**

```bash
git add docs/DATABASE_DRIFT_REPORT.md
git commit -m "chore: add branch and DB drift report with inspection SQL"
```

---

### Task 2: Disable Cron + Webhook

**Files:**
- Modify: `vercel.json`
- Modify: `src/app/api/cron/cleanup-orders/route.ts`
- Modify: `src/app/api/payments/webhook/route.ts`
- Test: `tests/unit/api-cron-webhook.test.ts`

**Interfaces:**
- Produces: both endpoints return `410 Gone`; `vercel.json` has no `crons` key

- [ ] **Step 1: Write failing tests for disabled endpoints**

Create `tests/unit/api-cron-webhook.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';

describe('GET /api/cron/cleanup-orders', () => {
  it('returns 410 Gone', async () => {
    const { GET } = await import('@/app/api/cron/cleanup-orders/route');
    const req = new Request('http://localhost/api/cron/cleanup-orders');
    const res = await GET(req as never);
    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.disabled).toBe(true);
  });
});

describe('POST /api/payments/webhook', () => {
  it('returns 410 Gone', async () => {
    const { POST } = await import('@/app/api/payments/webhook/route');
    const req = new Request('http://localhost/api/payments/webhook', { method: 'POST', body: '{}' });
    const res = await POST(req as never);
    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.disabled).toBe(true);
  });
});
```

- [ ] **Step 2: Run — expect FAIL (currently returns 200/401)**

Run: `npx vitest run tests/unit/api-cron-webhook.test.ts`
Expected: FAIL (tests not passing yet)

- [ ] **Step 3: Rewrite `src/app/api/cron/cleanup-orders/route.ts`**

Replace the entire file. The handler returns `NextResponse.json({ disabled: true, reason: '...' }, { status: 410 })`. Add a block comment at the top describing the future non-destructive archival strategy:

```
/*
 * CRON DESACTIVADO — Corte 7A
 *
 * El cron anterior eliminaba pedidos sin filtrar por estado,
 * destruyendo pedidos activos, pagados y en reparto (CRITICAL-4).
 *
 * Estrategia futura de archivado (NO destructiva):
 * - Crear tabla `orders_archive` con la misma estructura que `orders`.
 * - Mover (INSERT + DELETE) solo pedidos con status='ENTREGADO' y
 *   payment_status IN ('PAID','CANCELLED') con más de 30 días de antigüedad.
 * - Mantener un índice de búsqueda por order_number y customer_id.
 * - Nunca eliminar pedidos activos, en reparto, o con payment_status='AWAITING_PAYMENT'.
 * - El cron se reactiva únicamente cuando este mecanismo esté implementado y probado.
 */
```

Both GET export must return 410.

- [ ] **Step 4: Rewrite `src/app/api/payments/webhook/route.ts`**

Replace the entire file. POST returns `NextResponse.json({ disabled: true, reason: 'Webhook requires HMAC signature verification. Not yet implemented.' }, { status: 410 })`.

- [ ] **Step 5: Remove `crons` block from `vercel.json`**

```json
{}
```

- [ ] **Step 6: Run tests — expect PASS**

Run: `npx vitest run tests/unit/api-cron-webhook.test.ts`
Expected: PASS (both 410 assertions)

- [ ] **Step 7: Verify build still passes**

Run: `npm run build`
Expected: `✓ Compiled successfully`

- [ ] **Step 8: Commit**

```bash
git add vercel.json src/app/api/cron/cleanup-orders/route.ts src/app/api/payments/webhook/route.ts tests/unit/api-cron-webhook.test.ts
git commit -m "security: disable destructive cron and unsigned webhook (CRITICAL-3, CRITICAL-4)"
```

---

### Task 3: Lint Fix + Test Infrastructure

**Files:**
- Modify: `src/hooks/useKitchenRole.ts:20-29`
- Create: `vitest.config.ts`
- Create: `playwright.config.ts`
- Modify: `package.json`

**Interfaces:**
- Produces: `npm run test` runs Vitest; `npm run test:e2e` runs Playwright; lint passes clean

- [ ] **Step 1: Fix lint error in `src/hooks/useKitchenRole.ts:20-29`**

The error is `setState called synchronously inside useEffect`. Replace the `useEffect` body that calls `setRole`, `setUserId`, `setHasSession` synchronously with `useLayoutEffect` (for synchronous reads that need to prevent flicker) or move to a lazy initial state pattern. The simplest correct fix: use `useState` lazy initializer to read from `localStorage` on first render, eliminating the effect for initial state:

```typescript
// Replace lines 17-29 with:
const [role, setRole] = useState<KitchenRole>(() => {
  const session = getStoredKitchenSession();
  return session?.role ?? defaultRole;
});
const [userId, setUserId] = useState<number>(() => {
  const session = getStoredKitchenSession();
  return session?.userId ?? 1;
});
const [hasSession, setHasSession] = useState<boolean>(() => {
  return getStoredKitchenSession() !== null;
});
const [isReady, setIsReady] = useState(true);  // always ready after lazy init
```

Remove the `useEffect` block that called `setRole`/`setUserId`/`setHasSession` (lines 20-30 in the original). Keep the two `useEffect` blocks that persist to localStorage.

- [ ] **Step 2: Run lint — expect 0 errors**

Run: `npm run lint`
Expected: `0 problems`

- [ ] **Step 3: Add dev dependencies**

```bash
npm install --save-dev vitest @vitest/coverage-v8 @vitejs/plugin-react vite-tsconfig-paths
npm install --save-dev @playwright/test
```

- [ ] **Step 4: Create `vitest.config.ts`**

```typescript
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/unit/**/*.test.ts'],
    setupFiles: [],
  },
});
```

- [ ] **Step 5: Create `playwright.config.ts`**

```typescript
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: true,
  },
});
```

- [ ] **Step 6: Add scripts to `package.json`**

Add to `"scripts"`:
```json
"test": "vitest run",
"test:watch": "vitest",
"test:e2e": "playwright test"
```

- [ ] **Step 7: Verify baseline**

Run: `npm run test`
Expected: "No test files found" or passes with 0 tests (test dir is empty now)

- [ ] **Step 8: Commit**

```bash
git add src/hooks/useKitchenRole.ts vitest.config.ts playwright.config.ts package.json package-lock.json
git commit -m "fix: resolve setState-in-effect lint error; add vitest and playwright"
```

---

### Task 4: DB Migrations (staff_roles, paid_by, process_staff_payment)

**Files:**
- Create: `supabase/migrations/20261130100000_add_staff_roles.sql`
- Create: `supabase/migrations/20261130110000_process_staff_payment.sql`

**Interfaces:**
- Produces: two SQL migration files ready for `supabase db push` (not to be run against production now)

- [ ] **Step 1: Create `supabase/migrations/20261130100000_add_staff_roles.sql`**

```sql
-- Corte 7A: Real staff authentication foundation.
-- Adds CAJA role, staff_roles table, and paid_by column to orders.
-- DO NOT apply to production until Corte 7A is fully tested locally.

-- 1. Add CAJA to app_role enum (safe: ADD VALUE is non-transactional in PG)
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'CAJA';

-- 2. Create staff_roles table (source of truth for staff authorization)
CREATE TABLE IF NOT EXISTS public.staff_roles (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role       public.app_role NOT NULL,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_roles_role
  ON public.staff_roles(role);

-- 3. Add paid_by to orders (uuid of the staff member who registered the payment)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS paid_by uuid NULL
    REFERENCES auth.users(id) ON DELETE SET NULL;

-- 4. RLS on staff_roles: only service_role can read/write.
--    Staff cannot see or modify their own role record.
ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY staff_roles_service_only
  ON public.staff_roles
  USING (false)
  WITH CHECK (false);
-- Service role bypasses RLS; this policy blocks all other roles.
```

- [ ] **Step 2: Create `supabase/migrations/20261130110000_process_staff_payment.sql`**

The RPC must be atomic: lock order, verify AWAITING_PAYMENT (and not CANCELLED/PAID), validate method, verify amount, insert payment, update order, call finalize_customer_purchase (surface warning on error), return result.

NOTE: The `payment_status` enum values in production may differ from local migrations. The function uses text comparison so it works with either `AWAITING_PAYMENT` or `PENDIENTE` — but the implementer must check DATABASE_DRIFT_REPORT.md after schema inspection and update these values if the real production enum uses different names. The function should include a comment listing the expected values.

```sql
-- Corte 7A: Atomic, idempotent payment processing.
-- Replaces the three-step API route sequence with a single transaction.
-- SECURITY DEFINER so it runs with elevated privileges;
-- caller must be authenticated staff (enforced in the API route, not here).
--
-- Expected payment_status values: 'AWAITING_PAYMENT' (or 'PENDIENTE' if production drift).
-- Update the terminal-state check below after running schema inspection queries.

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

  -- Reject any terminal state (not just duplicate payment, also CANCELLED orders)
  -- Adjust enum value strings if production uses PENDIENTE/APROBADO/CANCELADO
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

  -- Insert payment record
  -- Use payment_status value that matches the real production enum
  INSERT INTO public.payments (order_id, provider, status, amount_cents, method)
  VALUES (p_order_id, p_method, 'PENDIENTE', p_amount_cents, p_method)
  RETURNING id INTO v_payment_id;

  -- Update order: mark paid, record who authorized it
  -- Use payment_status value that matches the real production enum
  UPDATE public.orders
  SET payment_status = 'PAID',
      paid_at        = now(),
      paid_by        = p_staff_user_id,
      updated_at     = now()
  WHERE id = p_order_id;

  -- Finalize customer purchase (points + history snapshot)
  -- Errors are surfaced as a warning in the response — the payment is committed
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

-- Revoke execute from all roles; only service_role (which bypasses this) can call it
REVOKE EXECUTE ON FUNCTION public.process_staff_payment FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.process_staff_payment FROM anon;
REVOKE EXECUTE ON FUNCTION public.process_staff_payment FROM authenticated;

-- Also restrict existing RPCs that are SECURITY DEFINER (must run after they exist in DB)
-- Uncomment and run only if these functions exist in production:
-- REVOKE EXECUTE ON FUNCTION public.create_order_with_items FROM anon;
-- REVOKE EXECUTE ON FUNCTION public.finalize_customer_purchase FROM anon;
-- REVOKE EXECUTE ON FUNCTION public.finalize_customer_purchase FROM authenticated;
-- NOTE: create_order_with_items needs to remain callable by authenticated (kiosk/customer flow uses it)
-- Verify before revoking by checking existing grants with query #6 from DATABASE_DRIFT_REPORT.md
```

- [ ] **Step 3: Validate SQL syntax locally**

Run: `npx supabase db lint --local` (or dry-run if Supabase CLI is available)
If CLI unavailable: paste each file into the Supabase SQL editor in dry-run mode and confirm no parse errors; document result in `docs/DATABASE_DRIFT_REPORT.md`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20261130100000_add_staff_roles.sql supabase/migrations/20261130110000_process_staff_payment.sql docs/DATABASE_DRIFT_REPORT.md
git commit -m "feat(db): add staff_roles table, CAJA role, paid_by column, process_staff_payment RPC"
```

---

### Task 5: `src/lib/staff-auth.ts`

**Files:**
- Create: `src/lib/staff-auth.ts`
- Create: `tests/helpers/mock-supabase.ts`
- Create: `tests/unit/staff-auth.test.ts`

**Interfaces:**
- Produces:
  ```typescript
  export type StaffRole = 'ADMIN' | 'PLANCHA' | 'FREIDORA' | 'EMPAQUETADO' | 'CAJA';

  export interface StaffContext {
    role: StaffRole;
    userId: string;        // uuid from auth.users
    accessToken: string;   // the verified Bearer token (for downstream use if needed)
  }

  export class StaffAuthError extends Error {
    statusCode: 401 | 403;
  }

  export function extractBearerToken(request: NextRequest): string | null
  export async function getStaffContext(request: NextRequest): Promise<StaffContext>
  export function ensureStaffRole(role: StaffRole, allowed: StaffRole[]): void
  // throws StaffAuthError(403) if role not in allowed
  ```

- [ ] **Step 1: Create `tests/helpers/mock-supabase.ts`**

```typescript
import { vi } from 'vitest';

export function makeMockSupabaseAdmin(overrides?: {
  authUser?: { id: string } | null;
  authError?: { message: string } | null;
  staffRole?: { role: string; is_active: boolean } | null;
  staffError?: { message: string } | null;
}) {
  // IMPORTANT: authUser is null ONLY when authError is explicitly set, OR when
  // overrides.authUser is explicitly set to null. Never default to an ADMIN user
  // when auth fails — that would mask security bugs.
  const hasAuthError = overrides?.authError != null;
  const authUserExplicitlyNull = 'authUser' in (overrides ?? {}) && overrides!.authUser === null;
  const authUser = (hasAuthError || authUserExplicitlyNull) ? null : (overrides?.authUser ?? { id: 'uuid-staff-1' });
  const authError = overrides?.authError ?? null;
  const staffRole = overrides?.staffRole ?? { role: 'ADMIN', is_active: true };
  const staffError = overrides?.staffError ?? null;

  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: authUser },
        error: authError,
      }),
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: staffRole, error: staffError }),
    }),
  };
}
```

- [ ] **Step 2: Write failing tests in `tests/unit/staff-auth.test.ts`**

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: vi.fn() }));

import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { makeMockSupabaseAdmin } from '../helpers/mock-supabase';

function makeRequest(authHeader?: string) {
  return new NextRequest('http://localhost/api/test', {
    headers: authHeader ? { authorization: authHeader } : {},
  });
}

describe('getStaffContext', () => {
  it('returns StaffContext for valid token and active staff', async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeMockSupabaseAdmin({ staffRole: { role: 'ADMIN', is_active: true } }) as never
    );
    const ctx = await getStaffContext(makeRequest('Bearer valid-token'));
    expect(ctx.role).toBe('ADMIN');
    expect(ctx.userId).toBe('uuid-staff-1');
  });

  it('throws StaffAuthError 401 when no bearer token', async () => {
    await expect(getStaffContext(makeRequest())).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('throws StaffAuthError 401 when x-role header sent instead of Bearer token', async () => {
    // The classic CRITICAL-1 attack vector
    const req = new NextRequest('http://localhost/api/test', {
      headers: { 'x-role': 'ADMIN', 'x-user-id': '1' },
    });
    await expect(getStaffContext(req)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('throws StaffAuthError 401 when Supabase rejects the JWT', async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeMockSupabaseAdmin({ authUser: null, authError: { message: 'Invalid JWT' } }) as never
    );
    await expect(getStaffContext(makeRequest('Bearer bad-token'))).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('throws StaffAuthError 403 when staff record not found in staff_roles', async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeMockSupabaseAdmin({ staffRole: null }) as never
    );
    await expect(getStaffContext(makeRequest('Bearer valid-token'))).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('throws StaffAuthError 403 when staff is_active = false', async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeMockSupabaseAdmin({ staffRole: { role: 'PLANCHA', is_active: false } }) as never
    );
    await expect(getStaffContext(makeRequest('Bearer valid-token'))).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});

describe('ensureStaffRole', () => {
  it('passes when role is in allowed list', () => {
    expect(() => ensureStaffRole('ADMIN', ['ADMIN', 'CAJA'])).not.toThrow();
  });

  it('throws StaffAuthError 403 when role is not in allowed list', () => {
    expect(() => ensureStaffRole('PLANCHA', ['ADMIN', 'CAJA'])).toThrow(StaffAuthError);
  });
});
```

- [ ] **Step 3: Run tests — expect FAIL**

Run: `npm run test tests/unit/staff-auth.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 4: Implement `src/lib/staff-auth.ts`**

Implement `extractBearerToken`, `getStaffContext`, `ensureStaffRole`, `StaffAuthError`.

`getStaffContext` must:
1. Call `extractBearerToken(request)` → throw `StaffAuthError(401)` if null
2. Call `getSupabaseAdmin().auth.getUser(token)` → throw `StaffAuthError(401)` if error or no user
3. Query `staff_roles` with `.eq('user_id', user.id).single()` → throw `StaffAuthError(403)` if not found
4. Check `staffRecord.is_active` → throw `StaffAuthError(403, 'Account deactivated')` if false
5. Return `{ role: staffRecord.role as StaffRole, userId: user.id, accessToken: token }`

- [ ] **Step 5: Run tests — expect PASS**

Run: `npm run test tests/unit/staff-auth.test.ts`
Expected: 7 tests PASS

- [ ] **Step 6: Commit**

```bash
git add src/lib/staff-auth.ts tests/unit/staff-auth.test.ts tests/helpers/mock-supabase.ts
git commit -m "feat: implement getStaffContext with server-verified JWT and staff_roles check"
```

---

### Task 6: `kitchenFetch` Interface + Dependent Hooks

**Files:**
- Modify: `src/lib/kitchen/fetch.ts`
- Modify: `src/lib/useRealtimeKitchen.ts`
- Modify: `src/hooks/useAwaitingPaymentCount.ts`

**Interfaces:**
- Consumes: nothing new (pure interface change)
- Produces:
  ```typescript
  // src/lib/kitchen/fetch.ts
  export async function kitchenFetch(
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    options: { accessToken: string }
  ): Promise<Response>
  // Sends: Authorization: Bearer <accessToken>
  // Does NOT send x-role or x-user-id headers
  ```

  ```typescript
  // src/lib/useRealtimeKitchen.ts — updated types
  type OrdersFetcher<T> = (params: {
    role: KitchenRole;      // kept for client-side display logic
    accessToken: string;    // replaces userId
    signal: AbortSignal;
  }) => Promise<T>;

  type UseRealtimeKitchenOptions<T> = {
    role: KitchenRole;
    accessToken: string;    // replaces userId
    // rest unchanged
  };
  ```

  ```typescript
  // src/hooks/useAwaitingPaymentCount.ts
  type UseAwaitingPaymentCountOptions = {
    role: KitchenRole;
    accessToken: string;    // replaces userId
    enabled?: boolean;
  };
  ```

- [ ] **Step 1: Update `src/lib/kitchen/fetch.ts`**

Change `options` parameter from `{ role: KitchenRole; userId: number }` to `{ accessToken: string }`. Replace the `buildKitchenHeaders` call with a single `headers.set('Authorization', 'Bearer ' + options.accessToken)`. Remove the `import { buildKitchenHeaders }` line.

- [ ] **Step 2: Update `src/lib/useRealtimeKitchen.ts`**

Replace every occurrence of `userId: number` with `accessToken: string` in the `OrdersFetcher` type, `UseRealtimeKitchenOptions`, and the hook's destructured parameters. Update the channel name from `kitchen-${station}-${role}-${userId}` to `kitchen-${station}-${role}` (userId no longer available here). Update the `runFetch` call to pass `{ role, accessToken, signal }` instead of `{ role, userId, signal }`.

- [ ] **Step 3: Update `src/hooks/useAwaitingPaymentCount.ts`**

Replace `userId: number` with `accessToken: string` in `UseAwaitingPaymentCountOptions` and the destructured hook params. Update the `kitchenFetch` call to pass `{ accessToken }` instead of `{ role, userId }`. Update the channel name from `awaiting-payment-${role}-${userId}` to `awaiting-payment-${role}`.

- [ ] **Step 4: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: 0 errors (pages calling these hooks will show errors — that's expected and will be fixed in Tasks 10–11)

Note: TypeScript errors in page files are acceptable at this step because page files still pass `userId` which is now type-incompatible. The errors confirm the interface change propagated correctly.

- [ ] **Step 5: Commit**

```bash
git add src/lib/kitchen/fetch.ts src/lib/useRealtimeKitchen.ts src/hooks/useAwaitingPaymentCount.ts
git commit -m "refactor: kitchenFetch now uses Bearer token instead of x-role/x-user-id headers"
```

---

### Task 7: Protect All Admin API Endpoints

**Files:**
- Modify: `src/lib/auth.ts`
- Modify: `src/app/api/orders/route.ts` (GET and POST handlers)
- Modify: `src/app/api/orders/[id]/route.ts` (GET and PATCH handlers)
- Modify: `src/app/api/orders/[id]/ticket/route.ts`
- Modify: `src/app/api/orders/[id]/printed/route.ts`
- Modify: `src/app/api/orders/today/route.ts`
- Modify: `src/app/api/order-items/[id]/route.ts`
- Create: `tests/unit/api-orders.test.ts`

**Interfaces:**
- Consumes: `getStaffContext`, `ensureStaffRole`, `StaffAuthError` from `src/lib/staff-auth.ts`
- Produces: all 7 endpoints reject requests with fake `x-role`/`x-user-id` headers with 401

- [ ] **Step 1: Deprecate `src/lib/auth.ts`**

Add `/** @deprecated Use getStaffContext from src/lib/staff-auth.ts instead */` JSDoc to `getAuthContext`. Do not delete the file — it may still be referenced during this task.

- [ ] **Step 2: Write failing tests in `tests/unit/api-orders.test.ts`**

```typescript
import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock('@/lib/staff-auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/staff-auth')>();
  return { ...actual, getStaffContext: vi.fn() };
});

import { getStaffContext } from '@/lib/staff-auth';
import { StaffAuthError } from '@/lib/staff-auth';

function rejectWith401() {
  vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(401, 'Unauthorized'));
}

describe('GET /api/orders — rejects fake x-role headers', () => {
  it('returns 401 when x-role ADMIN header sent without valid JWT', async () => {
    rejectWith401();
    const { GET } = await import('@/app/api/orders/route');
    const req = new NextRequest('http://localhost/api/orders', {
      headers: { 'x-role': 'ADMIN', 'x-user-id': '1' },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('returns 401 when no auth at all', async () => {
    rejectWith401();
    const { GET } = await import('@/app/api/orders/route');
    const res = await GET(new NextRequest('http://localhost/api/orders'));
    expect(res.status).toBe(401);
  });
});

describe('GET /api/orders/today — ADMIN only', () => {
  it('returns 403 when staff is PLANCHA role', async () => {
    vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(403, 'Forbidden'));
    const { GET } = await import('@/app/api/orders/today/route');
    const res = await GET(new NextRequest('http://localhost/api/orders/today', {
      headers: { authorization: 'Bearer valid-but-wrong-role' },
    }));
    expect(res.status).toBe(403);
  });
});

describe('PATCH /api/order-items/[id] — rejects x-role', () => {
  it('returns 401 when x-role PLANCHA header sent without JWT', async () => {
    rejectWith401();
    const { PATCH } = await import('@/app/api/order-items/[id]/route');
    const req = new NextRequest('http://localhost/api/order-items/1', {
      method: 'PATCH',
      headers: { 'x-role': 'PLANCHA', 'x-user-id': '2' },
      body: JSON.stringify({ status: 'EN_PREPARACION' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 3: Run — expect FAIL (currently returns 200 with fake headers)**

Run: `npm run test tests/unit/api-orders.test.ts`
Expected: FAIL

- [ ] **Step 4: Migrate each endpoint from `getAuthContext` to `getStaffContext`**

For each file listed above, replace:
```typescript
// OLD
const auth = getAuthContext(request);  // or inline header reading
ensureRole(auth.role, ['ADMIN', ...]);
```
with:
```typescript
// NEW
const auth = await getStaffContext(request);
ensureStaffRole(auth.role, ['ADMIN', ...]);
```

Update error catch blocks to handle `StaffAuthError`:
```typescript
} catch (error) {
  if (error instanceof StaffAuthError) {
    return jsonError(error.message, error.statusCode);
  }
  // existing fallback
}
```

For `src/app/api/orders/[id]/printed/route.ts`: **Anonymous requests MUST NOT be accepted.** Create `src/lib/kiosk-auth.ts` (also added to File Structure) and use it here:

```typescript
// src/lib/kiosk-auth.ts
import type { NextRequest } from 'next/server';

export function validateKioskRequest(request: NextRequest): boolean {
  const deviceToken = process.env.KIOSK_DEVICE_TOKEN;
  if (!deviceToken) return false; // env not set = kiosk mode not configured
  const header = request.headers.get('x-kiosk-token');
  return header === deviceToken;
}
```

New logic for `PATCH /api/orders/[id]/printed`:
- If `type=customer`: call `validateKioskRequest(request)`. If valid kiosk token AND order has `customer_id IS NULL` → allow. Else if valid staff JWT (call `getStaffContext`) → allow. Else → 401.
- If `type=packaging`: always requires staff JWT (`getStaffContext`). No kiosk access to packaging tickets.
- The order's `customer_id IS NULL` check prevents a kiosk from printing tickets for customer orders placed through the customer app.

For `src/app/api/orders/route.ts POST`: the existing three-mode detection (STAFF / CUSTOMER / KIOSK) stays. Replace only the STAFF branch's `getAuthContext(request)` call with `getStaffContext(request)`.

Remove all `import { getAuthContext, ensureRole } from '@/lib/auth'` where replaced. Keep the import in files that still use the deprecated version during transition.

- [ ] **Step 5: Run tests — expect PASS**

Run: `npm run test tests/unit/api-orders.test.ts`
Expected: 3 tests PASS

- [ ] **Step 6: Run build**

Run: `npm run build`
Expected: `✓ Compiled successfully`

- [ ] **Step 7: Commit**

```bash
git add src/lib/auth.ts src/app/api/orders/ src/app/api/order-items/ tests/unit/api-orders.test.ts
git commit -m "security: replace x-role header auth with server-verified JWT on all admin endpoints (CRITICAL-1)"
```

---

### Task 8: Protect `/api/payments`

**Files:**
- Modify: `src/app/api/payments/route.ts`
- Create: `tests/unit/api-payments.test.ts`

**Interfaces:**
- Consumes: `getStaffContext`, `StaffAuthError` from `src/lib/staff-auth.ts`; `process_staff_payment` RPC from Task 4 migration
- Produces: payments endpoint requires ADMIN or CAJA role + amount matches order total

- [ ] **Step 1: Write failing tests in `tests/unit/api-payments.test.ts`**

```typescript
import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock('@/lib/staff-auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/staff-auth')>();
  return { ...actual, getStaffContext: vi.fn() };
});

import { getStaffContext, StaffAuthError } from '@/lib/staff-auth';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { makeMockSupabaseAdmin } from '../helpers/mock-supabase';

function makePaymentRequest(body: object, auth?: string) {
  return new NextRequest('http://localhost/api/payments', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { authorization: auth } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/payments — authentication', () => {
  it('returns 401 when no auth header', async () => {
    vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(401, 'Unauthorized'));
    const { POST } = await import('@/app/api/payments/route');
    const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 1000 }));
    expect(res.status).toBe(401);
  });

  it('returns 401 when x-role ADMIN header sent instead of JWT', async () => {
    vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(401, 'Unauthorized'));
    const { POST } = await import('@/app/api/payments/route');
    const req = new NextRequest('http://localhost/api/payments', {
      method: 'POST',
      headers: { 'x-role': 'ADMIN', 'x-user-id': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: 1, amount_cents: 1000 }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('returns 403 when staff role is PLANCHA', async () => {
    vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(403, 'Forbidden'));
    const { POST } = await import('@/app/api/payments/route');
    const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 1000 }, 'Bearer token'));
    expect(res.status).toBe(403);
  });
});

describe('POST /api/payments — amount validation (mocked RPC)', () => {
  beforeEach(() => {
    vi.mocked(getStaffContext).mockResolvedValue({
      role: 'ADMIN', userId: 'uuid-staff-1', accessToken: 'tok'
    });
  });

  it('returns 422 when amount does not match order total', async () => {
    const mockRpcResult = { data: { ok: false, reason: 'amount_mismatch', expected: 2000 }, error: null };
    const mockSupabase = { rpc: vi.fn().mockResolvedValue(mockRpcResult) };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);
    const { POST } = await import('@/app/api/payments/route');
    const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 999 }, 'Bearer tok'));
    expect(res.status).toBe(422);
  });

  it('returns 409 when order is already paid', async () => {
    const mockRpcResult = { data: { ok: false, reason: 'already_paid' }, error: null };
    const mockSupabase = { rpc: vi.fn().mockResolvedValue(mockRpcResult) };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);
    const { POST } = await import('@/app/api/payments/route');
    const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 1000 }, 'Bearer tok'));
    expect(res.status).toBe(409);
  });

  it('returns 200 on successful payment', async () => {
    const mockRpcResult = { data: { ok: true, payment_id: 42 }, error: null };
    const mockSupabase = { rpc: vi.fn().mockResolvedValue(mockRpcResult) };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);
    const { POST } = await import('@/app/api/payments/route');
    const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 1000, method: 'cash' }, 'Bearer tok'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });
});
```

- [ ] **Step 2: Run — expect FAIL**

Run: `npm run test tests/unit/api-payments.test.ts`
Expected: FAIL (currently no auth check on the endpoint)

- [ ] **Step 3: Rewrite `src/app/api/payments/route.ts`**

New structure:
1. `getStaffContext(request)` — throws `StaffAuthError` if not authenticated
2. `ensureStaffRole(auth.role, ['ADMIN', 'CAJA'])` — throws `StaffAuthError(403)` if wrong role
3. Parse `order_id`, `amount_cents`, `method` from body (keep existing validation)
4. Call `supabase.rpc('process_staff_payment', { p_order_id, p_amount_cents, p_method, p_staff_user_id: auth.userId })`
5. Inspect the returned `jsonb`:
   - `{ ok: false, reason: 'order_not_found' }` → 404
   - `{ ok: false, reason: 'already_paid' }` → 409
   - `{ ok: false, reason: 'amount_mismatch' }` → 422 with `{ error, expected: data.expected }`
   - `{ ok: true }` → 200 with `{ ok: true, payment_id: data.payment_id }`
6. Catch block handles `StaffAuthError` with its `statusCode`

Remove: the old three-step sequence (insert payment, update order, call finalize separately).

- [ ] **Step 4: Run tests — expect PASS**

Run: `npm run test tests/unit/api-payments.test.ts`
Expected: 6 tests PASS

- [ ] **Step 5: Run build**

Run: `npm run build`
Expected: `✓ Compiled successfully`

- [ ] **Step 6: Commit**

```bash
git add src/app/api/payments/route.ts tests/unit/api-payments.test.ts
git commit -m "security: protect /api/payments — require staff JWT, validate amount vs server total (CRITICAL-2)"
```

---

### Task 9: Staff Login Page + `useStaffSession` Hook

**Files:**
- Create: `src/hooks/useStaffSession.ts`
- Create: `src/app/staff/login/page.tsx`
- Create: `src/app/staff/layout.tsx`

**Interfaces:**
- Produces:
  ```typescript
  // src/hooks/useStaffSession.ts
  export type StaffRole = 'ADMIN' | 'PLANCHA' | 'FREIDORA' | 'EMPAQUETADO' | 'CAJA';

  export interface StaffSession {
    role: StaffRole | null;
    userId: string | null;
    accessToken: string | null;
    isLoading: boolean;
    isAuthenticated: boolean;
    signOut: () => Promise<void>;
  }

  export function useStaffSession(): StaffSession
  ```

  The hook:
  1. Calls `supabaseBrowser.auth.getSession()` on mount.
  2. Fetches `GET /api/staff/me` with the access token to retrieve the role from `staff_roles`.
  3. Subscribes to `supabaseBrowser.auth.onAuthStateChange` to react to sign-out.
  4. `signOut` calls `supabaseBrowser.auth.signOut()`.

- [ ] **Step 1: Create `/api/staff/me` route**

Create `src/app/api/staff/me/route.ts`. It calls `getStaffContext(request)` and returns `{ role, userId }`. This is the endpoint `useStaffSession` polls after login to confirm role.

```typescript
// returns 200 { role: StaffRole, userId: string }
// returns 401/403 on auth failure
export async function GET(request: NextRequest): Promise<NextResponse>
```

- [ ] **Step 2: Implement `src/hooks/useStaffSession.ts`**

The hook must not call the API during SSR (guard with `typeof window === 'undefined'`). It calls `GET /api/staff/me` only after getting a valid Supabase session. Result is memoized until `onAuthStateChange` fires. `isLoading` is `true` until the first check completes.

- [ ] **Step 3: Create `src/app/staff/layout.tsx`**

Minimal layout: `export default function StaffLayout({ children }) { return <>{children}</>; }`

- [ ] **Step 4: Create `src/app/staff/login/page.tsx`**

Login form:
- Two inputs: `email` (type email) and `password` (type password).
- On submit: `supabaseBrowser.auth.signInWithPassword({ email, password })`.
- On success: redirect to `/cocina` (the role-based routing happens in the cocina landing page).
- On error: display `"Credenciales incorrectas."` (never expose the specific Supabase error message to avoid user enumeration).
- If session already exists on mount: redirect to `/cocina` immediately.
- No link to public registration — this is staff only.

- [ ] **Step 5: Verify login page renders**

Run: `npm run build`
Expected: `/staff/login` appears in the route list as a static page.

- [ ] **Step 6: Commit**

```bash
git add src/hooks/useStaffSession.ts src/app/staff/ src/app/api/staff/
git commit -m "feat: add staff login page and useStaffSession hook with real Supabase Auth"
```

---

### Task 10: Cocina Landing Page — Remove PIN Modal

**Files:**
- Modify: `src/app/cocina/page.tsx`

**Interfaces:**
- Consumes: `useStaffSession` from `src/hooks/useStaffSession.ts`

- [ ] **Step 1: Rewrite `src/app/cocina/page.tsx`**

Replace the PIN modal entirely. New behavior:
1. Call `useStaffSession()`. While `isLoading`, render a loading state.
2. If `!isAuthenticated`, call `router.replace('/staff/login')` and render null.
3. If authenticated: show the station grid. Each station button navigates to its page directly (no PIN gate). The `role` from the session determines which station button is highlighted or auto-redirected.
   - `ADMIN` → show all stations + Caja
   - `PLANCHA` → highlight Plancha card, still show others for ADMIN override
   - `FREIDORA` → highlight Freidora
   - `EMPAQUETADO` → highlight Empaquetado
   - `CAJA` → show Caja button prominently

Remove:
- All `NEXT_PUBLIC_KITCHEN_PIN_*` env var reads
- `resolvePin` function
- `PLANCHA_PIN`, `FREIDORA_PIN`, `EMPAQUETADO_PIN` constants
- `RoleOption.pin` field
- PIN modal component and state

Add "Cerrar sesión" button that calls `useStaffSession().signOut()` then `router.replace('/staff/login')`.

- [ ] **Step 2: Run build**

Run: `npm run build`
Expected: `✓ Compiled successfully`; no references to `NEXT_PUBLIC_KITCHEN_PIN_*` in the bundle.

- [ ] **Step 3: Commit**

```bash
git add src/app/cocina/page.tsx
git commit -m "security: remove PIN modal from cocina landing; auth gate via Supabase session (HIGH-1, HIGH-2)"
```

---

### Task 11: Caja + Kitchen Station Pages — Real Auth

**Files:**
- Modify: `src/hooks/useCajaSession.ts`
- Modify: `src/app/caja/page.tsx`
- Modify: `src/app/cocina/plancha/page.tsx`
- Modify: `src/app/cocina/freidora/page.tsx`
- Modify: `src/app/cocina/empaquetado/page.tsx`

**Interfaces:**
- Consumes: `useStaffSession` (Task 9); `kitchenFetch` with `{ accessToken }` (Task 6)

- [ ] **Step 1: Update `src/hooks/useCajaSession.ts`**

Replace entirely. The hook now simply re-exports `useStaffSession`:
```typescript
export { useStaffSession as useCajaSession } from './useStaffSession';
```
This removes the hardcoded `CAJA_ROLE = 'ADMIN'` and the localStorage userId fallback.

- [ ] **Step 2: Update `src/app/caja/page.tsx`**

The component calls `useCajaSession()` which now returns `StaffSession`. Changes:
1. If `!isAuthenticated`, redirect to `/staff/login`.
2. Replace every `kitchenFetch(..., { role, userId })` call with `kitchenFetch(..., { accessToken: accessToken! })`.
3. Remove all `role` and `userId` usages as `kitchenFetch` arguments (keep `role` only for display logic if any).

- [ ] **Step 3: Update kitchen station pages (plancha, freidora, empaquetado)**

For each of the three pages, the `useKitchenRole(STATION)` call must change to `useStaffSession()`. Key changes:
1. Replace `useKitchenRole(defaultRole)` with `const { role, accessToken, isLoading, isAuthenticated } = useStaffSession()`.
2. If `isLoading` → render loading state. If `!isAuthenticated` → `router.replace('/staff/login')`.
3. Update the `useRealtimeKitchen` options: replace `userId` with `accessToken`.
4. Update the `useAwaitingPaymentCount` options: replace `userId` with `accessToken`.
5. Update every `kitchenFetch` call in the fetcher functions inside each page: replace `{ role, userId }` with `{ accessToken: accessToken! }`. The `role` is still passed to `useRealtimeKitchen` for display logic.

- [ ] **Step 4: Run TypeScript check**

Run: `npx tsc --noEmit`
Expected: 0 errors

- [ ] **Step 5: Run build**

Run: `npm run build`
Expected: `✓ Compiled successfully`

- [ ] **Step 6: Commit**

```bash
git add src/hooks/useCajaSession.ts src/app/caja/page.tsx src/app/cocina/plancha/page.tsx src/app/cocina/freidora/page.tsx src/app/cocina/empaquetado/page.tsx
git commit -m "feat: caja and kitchen stations now use real Supabase Auth session for API calls"
```

---

### Task 12: Middleware — Protect Staff Routes

**Files:**
- Modify: `src/middleware.ts`
- Modify: `package.json` (add `@supabase/ssr`)

**Interfaces:**
- Produces: requests to `/staff/*`, `/caja`, `/cocina/*` without a Supabase session cookie are redirected to `/staff/login`; customer paths are unaffected; `/cliente/*` and `/kiosco` are NEVER redirected to `/staff/login`; API routes are NOT in the matcher (API security is enforced in the routes themselves)

- [ ] **Step 1: Install `@supabase/ssr`**

```bash
npm install @supabase/ssr
```

Required for proper server-side session handling with Next.js cookies.

- [ ] **Step 2: Rewrite `src/middleware.ts`**

```typescript
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

const appMode = process.env.NEXT_PUBLIC_APP_MODE ?? 'customer';

const isStaffPath = (p: string) =>
  p === '/caja' || p.startsWith('/cocina') || p.startsWith('/staff');

const isCustomerPath = (p: string) =>
  p.startsWith('/cliente') || p.startsWith('/kiosco') || p === '/';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Never touch customer/kiosk paths — prevents redirect loops
  if (isCustomerPath(pathname)) {
    return NextResponse.next();
  }

  // Customer mode: redirect staff pages to /kiosco (preserves V1 behavior)
  if (appMode === 'customer' && isStaffPath(pathname) && pathname !== '/staff/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/kiosco';
    url.search = '';
    return NextResponse.redirect(url);
  }

  // Staff paths: check session cookie presence using @supabase/ssr
  // This is a UX gate only — cryptographic verification happens in API routes
  if (isStaffPath(pathname) && pathname !== '/staff/login') {
    const response = NextResponse.next();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll: (cookiesToSet) => {
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      }
    );
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      const url = request.nextUrl.clone();
      url.pathname = '/staff/login';
      url.search = '';
      return NextResponse.redirect(url);
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/cocina/:path*', '/caja', '/staff/:path*', '/ui-kit/:path*'],
};
```

Note: `supabase.auth.getSession()` reads from the cookie but does NOT verify the JWT cryptographically. It is a UX redirect gate only. The API routes use `getUser(token)` which verifies the JWT against Supabase. Do NOT use middleware session check as a security boundary.

- [ ] **Step 2: Run build**

Run: `npm run build`
Expected: `✓ Compiled successfully`; `ƒ Proxy (Middleware)` in the route list.

- [ ] **Step 3: Commit**

```bash
git add src/middleware.ts
git commit -m "feat: middleware redirects unauthenticated requests on staff routes to /staff/login"
```

---

### Task 13: RLS Migrations

**Files:**
- Create: `supabase/migrations/20261130120000_rls_policies.sql`

**Interfaces:**
- Produces: RLS enabled on `products`, `orders`, `customer_order_history`, `loyalty_accounts`; API routes use service role (bypass RLS) so existing functionality is unaffected

- [ ] **Step 1: Create `supabase/migrations/20261130120000_rls_policies.sql`**

```sql
-- Corte 7A: RLS policies for public-facing tables.
-- API routes use SUPABASE_SERVICE_ROLE_KEY which bypasses RLS.
-- These policies protect against direct PostgREST access with the anon key.
-- DO NOT apply to production until tested locally.

-- ── products (public read-only) ───────────────────────────────────────────
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

CREATE POLICY products_public_read
  ON public.products
  FOR SELECT
  USING (true);
-- INSERT/UPDATE/DELETE: no policy = denied for anon and authenticated.
-- Staff uses service_role which bypasses RLS.

-- ── orders (customers see only their own) ────────────────────────────────
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- Authenticated clients can only see their own orders
CREATE POLICY orders_customer_read_own
  ON public.orders
  FOR SELECT
  USING (customer_id = auth.uid());

-- No INSERT/UPDATE/DELETE policy for anon/authenticated.
-- All order writes go through API routes with service_role.

-- ── customer_order_history ───────────────────────────────────────────────
ALTER TABLE public.customer_order_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY history_customer_read_own
  ON public.customer_order_history
  FOR SELECT
  USING (customer_id = auth.uid());

-- ── loyalty_accounts ─────────────────────────────────────────────────────
ALTER TABLE public.loyalty_accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY loyalty_customer_read_own
  ON public.loyalty_accounts
  FOR SELECT
  USING (user_id = auth.uid());
-- No write policies: points modified only via finalize_customer_purchase (SECURITY DEFINER).

-- ── payments (service_role only) ─────────────────────────────────────────
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
-- No SELECT/INSERT/UPDATE/DELETE policies = denied to anon and authenticated.
-- Only service_role (via API routes) can access payments.

-- ── loyalty_ledger (service_role only) ───────────────────────────────────
ALTER TABLE public.loyalty_ledger ENABLE ROW LEVEL SECURITY;
-- No policies = all access denied except service_role.

-- ── staff_roles (already locked in Task 4 migration) ─────────────────────
-- ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY already applied.
-- Policy 'staff_roles_service_only' already created.

-- ── order_items (derive from order ownership) ─────────────────────────────
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

-- A customer can read items from their own orders
CREATE POLICY order_items_customer_read_own
  ON public.order_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.customer_id = auth.uid()
    )
  );
-- No write policies: all writes through API routes with service_role.
```

- [ ] **Step 2: Document RLS assumptions in `docs/DATABASE_DRIFT_REPORT.md`**

Add a section "RLS Assumptions and Caveats":
- If `payment_status` enum in production uses `PENDIENTE/APROBADO` instead of `AWAITING_PAYMENT/PAID`, the `orders_customer_read_own` policy is unaffected (it doesn't filter by payment_status).
- If RLS is already enabled on some tables in production, running `ENABLE ROW LEVEL SECURITY` again is idempotent.
- The `create_order_with_items` and `finalize_customer_purchase` RPCs are `SECURITY DEFINER` and bypass RLS — they remain safe.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20261130120000_rls_policies.sql docs/DATABASE_DRIFT_REPORT.md
git commit -m "security: add RLS policies for products, orders, history, loyalty, payments (MEDIUM-1)"
```

---

### Task 14: Vitest Unit Test Suite

**Files:**
- Extend: all `tests/unit/*.test.ts` files from previous tasks
- Review Focus items are added here

**Interfaces:**
- Consumes: all implementations from Tasks 2, 5, 7, 8
- Produces: `npm run test` exits 0 with all tests passing

- [ ] **Step 1: Add Review Focus tests**

**RF-1** (expired/revoked JWT): already covered in Task 5 (`it rejects an inactive staff member`).

**RF-2** (duplicate payment race): add to `tests/unit/api-payments.test.ts`:
```typescript
it('returns 409 on concurrent payment for same order (already_paid from RPC)', async () => {
  vi.mocked(getStaffContext).mockResolvedValue({ role: 'ADMIN', userId: 'u1', accessToken: 'tok' });
  const mockSupabase = {
    rpc: vi.fn()
      .mockResolvedValueOnce({ data: { ok: true, payment_id: 1 }, error: null })
      .mockResolvedValueOnce({ data: { ok: false, reason: 'already_paid' }, error: null }),
  };
  vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);
  const { POST } = await import('@/app/api/payments/route');
  const req1 = makePaymentRequest({ order_id: 1, amount_cents: 1000, method: 'cash' }, 'Bearer tok');
  const req2 = makePaymentRequest({ order_id: 1, amount_cents: 1000, method: 'cash' }, 'Bearer tok');
  const [res1, res2] = await Promise.all([POST(req1), POST(req2)]);
  const statuses = [res1.status, res2.status].sort();
  expect(statuses).toEqual([200, 409]);
});
```

**RF-3** (kiosk prints any order): add to `tests/unit/api-orders.test.ts`:
```typescript
it('allows kiosk (no auth) to PATCH printed type=customer for any order_id', async () => {
  // This is intentional behavior for anonymous kiosk orders
  const mockSupabase = makeMockSupabaseAdmin();
  (mockSupabase.from as ReturnType<typeof vi.fn>).mockReturnValue({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { id: 1, printed_customer_at: null, printed_packaging_at: null }, error: null }),
  });
  vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);
  const { PATCH } = await import('@/app/api/orders/[id]/printed/route');
  const req = new NextRequest('http://localhost/api/orders/1/printed', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'customer' }),
  });
  const res = await PATCH(req, { params: Promise.resolve({ id: '1' }) });
  expect(res.status).not.toBe(401);
});
```

**RF-4** (signOut clears session): covered in Task 9 (Playwright test, not unit).

**RF-5** (delivery_fee injection): add to `tests/unit/api-payments.test.ts`:
```typescript
it('amount mismatch is caught by RPC even if delivery_fee was injected by client', async () => {
  // Client sends tampered amount_cents not matching order.total_cents
  vi.mocked(getStaffContext).mockResolvedValue({ role: 'ADMIN', userId: 'u1', accessToken: 'tok' });
  const mockSupabase = {
    rpc: vi.fn().mockResolvedValue({ data: { ok: false, reason: 'amount_mismatch', expected: 2000 }, error: null }),
  };
  vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);
  const { POST } = await import('@/app/api/payments/route');
  const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 500 }, 'Bearer tok'));
  expect(res.status).toBe(422);
});
```

- [ ] **Step 2: Run full unit test suite**

Run: `npm run test`
Expected: all tests PASS (target: ≥ 20 tests total)

- [ ] **Step 3: Run lint**

Run: `npm run lint`
Expected: 0 errors

- [ ] **Step 4: Run build**

Run: `npm run build`
Expected: `✓ Compiled successfully`

- [ ] **Step 5: Commit**

```bash
git add tests/unit/
git commit -m "test: complete Vitest unit suite — auth, orders, payments, cron/webhook endpoints"
```

---

### Task 15: Playwright E2E Test Suite

**Files:**
- Create: `tests/e2e/security.spec.ts`

**Interfaces:**
- Consumes: running Next.js dev server on port 3000 (started by Playwright webServer config)
- Produces: `npm run test:e2e` documents all 15 security scenarios from spec §9

Note: E2E tests that require a real Supabase `staff_roles` row cannot pass without a real DB connection. Mark those tests as `test.skip` with a comment `// requires: staff account in staff_roles table` and document the skip reason in `docs/SECURITY_TEST_RESULTS.md`. Tests that verify disabled endpoints, middleware redirects, and 4xx responses from the API can run without a real DB.

- [ ] **Step 1: Create `tests/e2e/security.spec.ts`**

```typescript
import { test, expect } from '@playwright/test';

// ── Disabled endpoints (no DB needed) ────────────────────────────────────

test('disabled cron returns 410', async ({ request }) => {
  const res = await request.get('/api/cron/cleanup-orders');
  expect(res.status()).toBe(410);
});

test('disabled webhook returns 410', async ({ request }) => {
  const res = await request.post('/api/payments/webhook', { data: { order_id: 1 } });
  expect(res.status()).toBe(410);
});

// ── Anonymous access to admin endpoints ───────────────────────────────────

test('anonymous user cannot GET /api/orders (401)', async ({ request }) => {
  const res = await request.get('/api/orders');
  expect(res.status()).toBe(401);
});

test('anonymous user cannot POST /api/payments (401)', async ({ request }) => {
  const res = await request.post('/api/payments', {
    data: { order_id: 1, amount_cents: 1000, method: 'cash' },
  });
  expect(res.status()).toBe(401);
});

test('anonymous user cannot GET /api/orders/today (401)', async ({ request }) => {
  const res = await request.get('/api/orders/today');
  expect(res.status()).toBe(401);
});

// ── Fake header injection (CRITICAL-1 attack vector) ─────────────────────

test('x-role ADMIN header alone returns 401 on /api/orders', async ({ request }) => {
  const res = await request.get('/api/orders', {
    headers: { 'x-role': 'ADMIN', 'x-user-id': '1' },
  });
  expect(res.status()).toBe(401);
});

test('x-role ADMIN header alone returns 401 on /api/payments', async ({ request }) => {
  const res = await request.post('/api/payments', {
    headers: { 'x-role': 'ADMIN', 'x-user-id': '1' },
    data: { order_id: 1, amount_cents: 1000, method: 'cash' },
  });
  expect(res.status()).toBe(401);
});

test('x-role PLANCHA cannot access /api/orders/today (401)', async ({ request }) => {
  const res = await request.get('/api/orders/today', {
    headers: { 'x-role': 'PLANCHA', 'x-user-id': '2' },
  });
  expect(res.status()).toBe(401);
});

// ── Middleware redirects ──────────────────────────────────────────────────

test('unauthenticated request to /caja redirects to /staff/login', async ({ page }) => {
  await page.context().clearCookies();
  await page.goto('/caja');
  await expect(page).toHaveURL(/\/staff\/login/);
});

test('unauthenticated request to /cocina redirects to /staff/login', async ({ page }) => {
  await page.context().clearCookies();
  await page.goto('/cocina');
  await expect(page).toHaveURL(/\/staff\/login/);
});

// ── Requires real DB / staff account (skipped without credentials) ────────

test.skip('authenticated staff can GET /api/orders (200)', async ({ request }) => {
  // requires: staff account in staff_roles table with role ADMIN
  // set env STAFF_TEST_EMAIL and STAFF_TEST_PASSWORD to run
});

test.skip('staff PLANCHA cannot access /api/orders/today (403)', async ({ request }) => {
  // requires: staff account with role PLANCHA in staff_roles
});

test.skip('authenticated customer cannot GET /api/orders (401)', async ({ request }) => {
  // requires: customer account with valid JWT
});

test.skip('staff can register payment and customer history is updated', async ({ request }) => {
  // requires: staff ADMIN or CAJA account + existing unpaid order
});

test.skip('reprinting ticket does not duplicate payment or points', async ({ request }) => {
  // requires: existing paid order
});

test.skip('deactivated staff member gets 403 with valid JWT', async ({ request }) => {
  // requires: staff account with is_active = false in staff_roles
});
```

- [ ] **Step 2: Run E2E tests (non-skipped only)**

Run: `npm run test:e2e -- --reporter=list 2>&1 | head -60`
Expected: ≥ 10 non-skipped tests pass; skipped tests display as skipped with reason.

- [ ] **Step 3: Run final full verification**

Run these in sequence:
```bash
npm run lint
npx tsc --noEmit
npm run test
npm run build
npm run test:e2e
git diff --stat origin/main
```

Expected: lint 0 errors, TypeScript 0 errors, all unit tests pass, build succeeds, E2E non-skipped pass.

- [ ] **Step 4: Commit**

```bash
git add tests/e2e/security.spec.ts playwright.config.ts
git commit -m "test: add Playwright E2E security suite — 10 live + 6 documented skipped scenarios"
```

---

### Task 16: Documentation Deliverables

**Files:**
- Create/update: `docs/SECURITY_HARDENING_REPORT.md`
- Update: `docs/DATABASE_DRIFT_REPORT.md` (add results section)
- Create: `docs/STAFF_AUTH_GUIDE.md`
- Create: `docs/SECURITY_TEST_RESULTS.md`
- Create: `docs/PRODUCTION_CONTAINMENT_PLAN.md`
- Create: `docs/PROGRESS.md`
- Update: `docs/ARCHITECTURE_V2.md` (§3.3 actual decisions)

- [ ] **Step 1: Create `docs/SECURITY_HARDENING_REPORT.md`**

Sections: Vulnerabilities Fixed (list CRITICAL/HIGH resolved with files and commits), Vulnerabilities Pending (list remaining MEDIUM/LOW), Files Modified, Migrations Created, New Variables Required, Known Limitations.

- [ ] **Step 2: Create `docs/STAFF_AUTH_GUIDE.md`**

Sections:
1. **Bootstrap primera cuenta admin**: exact steps in Supabase Dashboard (Authentication → Users → Invite/Create user; then SQL: `INSERT INTO public.staff_roles (user_id, role) VALUES ('<uuid>', 'ADMIN')`).
2. **Crear cuentas de estación**: same SQL pattern for each role.
3. **Desactivar un miembro**: `UPDATE public.staff_roles SET is_active = false WHERE user_id = '<uuid>'`. Effect is immediate — the JWT check will return 403 on the next request.
4. **Reactivar**: `UPDATE public.staff_roles SET is_active = true WHERE user_id = '<uuid>'`.
5. **Variables de entorno requeridas** (Corte 7A adds no new `NEXT_PUBLIC_*` vars; removes `NEXT_PUBLIC_KITCHEN_PIN_*`).
6. **Procedimiento de rollback**: if the new auth breaks production, the rollback is to revert to the last commit on `main` without the security hardening branch.

- [ ] **Step 3: Create `docs/SECURITY_TEST_RESULTS.md`**

Paste the actual output of:
```bash
npm run lint
npx tsc --noEmit
npm run test
npm run test:e2e
npm run build
git diff --stat origin/main
```

- [ ] **Step 4: Create `docs/PRODUCTION_CONTAINMENT_PLAN.md`**

Sections:
1. **Pre-deployment checklist** (migrations applied in order, first admin account created, all Vercel env vars updated, old `NEXT_PUBLIC_KITCHEN_PIN_*` vars removed).
2. **Migration application order**: `20261130100000` → `20261130110000` → `20261130120000`. Run via `supabase db push` on a staging project first.
3. **Rollback plan**: if any migration fails, run the undo queries (drop tables, drop columns, drop enum value — note: DROP VALUE not supported in PG < 14; document the alter-enum-revert workaround).
4. **Verifying health after deploy**: `GET /api/health` → 200, `GET /api/cron/cleanup-orders` → 410, `POST /api/payments` without auth → 401.
5. **Retiring old deployments**: retire `cachu-project-bzv2` and `cachu-project-531p` after traffic validation (see DEPLOYMENT_PLAN.md).

- [ ] **Step 5: Create `docs/PROGRESS.md`**

```markdown
# CACHUBURGER — Progreso por Cortes

## Corte 6A — Auditoría (completado)
- 17 hallazgos documentados en SECURITY_AUDIT.md
- 4 documentos de arquitectura y planeación creados

## Corte 7A — Hardening (en progreso / completado localmente)
- [x] Cron destructivo desactivado
- [x] Webhook sin firma desactivado
- [x] Auth de staff: cabeceras → JWT verificado en servidor
- [x] /api/payments: protegido + validación de monto
- [x] staff_roles + process_staff_payment migrations (local)
- [x] RLS migrations (local)
- [x] Vitest suite
- [x] Playwright E2E suite
- [ ] Migraciones aplicadas en producción (pendiente autorización)
- [ ] Primera cuenta admin creada (pendiente)
- [ ] Despliegues separados en Vercel (Corte 8A)
```

- [ ] **Step 6: Update `docs/ARCHITECTURE_V2.md` §3.3**

Add a subsection "Decisiones de implementación — Corte 7A" noting: `StaffAuthError` with `statusCode`, `staff_roles` table structure, `CAJA` role added, `process_staff_payment` RPC, `useStaffSession` hook API.

- [ ] **Step 7: Final verification + commit**

```bash
npm run lint && npx tsc --noEmit && npm run test && npm run build
git add docs/
git commit -m "docs: Corte 7A — SECURITY_HARDENING_REPORT, STAFF_AUTH_GUIDE, SECURITY_TEST_RESULTS, PRODUCTION_CONTAINMENT_PLAN, PROGRESS"
```

- [ ] **Step 8: Final git diff**

Run: `git diff --stat origin/main`
Record output in `docs/SECURITY_TEST_RESULTS.md`.
