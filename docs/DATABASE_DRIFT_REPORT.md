# Database Drift Report — Corte 7A

## SQL Inspection Queries

Paste each query in the Supabase SQL Editor to capture the current production schema state.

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
SELECT n.nspname AS schemaname, c.relname AS tablename,
       c.relrowsecurity AS rowsecurity,
       c.relforcerowsecurity AS forcerowsecurity
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
ORDER BY c.relname;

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

---

## Inferred Drifts from Code Analysis

The following drifts were identified during Corte 6A. Queries above should be used to confirm current production state before writing migrations.

- `create_order_with_items` local migration returns `bigint`; API expects `{order_id, order_number}` object
- `payment_status` local enum: `PENDIENTE/APROBADO/RECHAZADO/CANCELADO`; code uses `AWAITING_PAYMENT/PAID/CANCELLED`
- `orders.paid_by` exists in TypeScript type but absent from migrations
- Two duplicate init files: `init_schema.sql` (no timestamp) and `20260121231036_init_schema.sql`
- No RLS policies found in any migration

---

_This file is a living document. Fill in the "Current Production State" sections below after running the SQL queries above._

---

## Corte 7A — Task 4 SQL Validation (2026-11-30)

### Supabase CLI Status

`npx supabase db lint` was not run — Supabase CLI is not available in this environment.
Validation was performed by manual review of the two migration files against the existing schema.

### Files Validated

- `supabase/migrations/20261130100000_add_staff_roles.sql`
- `supabase/migrations/20261130110000_process_staff_payment.sql`

### Manual Review Findings

**20261130100000_add_staff_roles.sql**
- `ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'CAJA'` — safe, non-transactional in PG 12+.
- `CREATE TABLE IF NOT EXISTS public.staff_roles` — references `auth.users(id)`, valid FK target in Supabase.
- `CREATE INDEX IF NOT EXISTS idx_staff_roles_role` — syntactically correct.
- `ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'PENDIENTE'` — drift guard: column already exists in production but absent from local migrations; `IF NOT EXISTS` makes it idempotent.
- `ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS paid_at timestamptz NULL` — same drift guard.
- `ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS paid_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL` — new column per brief.
- `ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS method text NULL` — new column; required by `process_staff_payment` INSERT.
- `ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY` — correct syntax.
- `CREATE POLICY staff_roles_service_only ON public.staff_roles USING (false) WITH CHECK (false)` — deny-all policy; service_role bypasses RLS as intended.
- **Result: No syntax errors detected.**

**20261130110000_process_staff_payment.sql**
- `CREATE OR REPLACE FUNCTION public.process_staff_payment(bigint, int, text, uuid) RETURNS jsonb` — valid signature.
- `LANGUAGE plpgsql SECURITY DEFINER SET search_path = public` — correct.
- `p_method IS NULL OR trim(p_method) = ''` — null + empty string guard per correction #1.
- `SELECT total_cents, payment_status::text ... FOR UPDATE` — row-level lock; `payment_status::text` cast handles both enum and text column types.
- `NOT IN ('AWAITING_PAYMENT', 'PENDIENTE')` — handles both production and local enum values per correction #2.
- `CASE WHEN ... IN ('PAID', 'APROBADO') THEN 'already_paid' WHEN ... IN ('CANCELLED', 'CANCELADO') THEN 'order_cancelled'` — per correction #2.
- `INSERT INTO public.payments (..., method) VALUES (...)` — requires `method` column added in migration 1.
- `payments.status = 'PENDIENTE'` — local migration enum value; production value may differ (see enum drift note below).
- `UPDATE public.orders SET payment_status = 'PAID'` — matches production enum; will fail locally if applied against local enum (`APROBADO` is the local equivalent).
- `BEGIN ... SELECT public.finalize_customer_purchase(...) ... EXCEPTION WHEN OTHERS THEN v_finalize_warning := SQLERRM` — surfaces finalize errors as `finalize_warning` per correction #3.
- `RETURN jsonb_build_object('ok', true, ..., 'finalize_warning', v_finalize_warning)` — warning always present in response (null if no error) per correction #3.
- `REVOKE EXECUTE ON FUNCTION public.process_staff_payment(bigint, int, text, uuid) FROM PUBLIC/anon/authenticated` — explicit argument types used to avoid ambiguity; per correction #4.
- Commented-out REVOKEs for `create_order_with_items` and `finalize_customer_purchase` included per correction #4.
- **Result: No syntax errors detected.**

### Enum Drift Concerns

| Enum         | Local migration value | Production value (inferred from TS code) |
|---|---|---|
| payment_status (pending) | `PENDIENTE` | `AWAITING_PAYMENT` |
| payment_status (paid)    | `APROBADO`  | `PAID`             |
| payment_status (cancelled)| `CANCELADO` | `CANCELLED`        |

**Action required before production push:** Run query #14 from this report against production to confirm enum values. If production uses `AWAITING_PAYMENT/PAID/CANCELLED`:
- The `UPDATE public.orders SET payment_status = 'PAID'` line is correct as-is.
- Change `payments.status = 'PENDIENTE'` to `'AWAITING_PAYMENT'` in the INSERT.
- The `NOT IN ('AWAITING_PAYMENT', 'PENDIENTE')` guard is already dual-safe and needs no change.

If production still uses `PENDIENTE/APROBADO/CANCELADO`:
- Change `payment_status = 'PAID'` to `payment_status = 'APROBADO'` in the UPDATE.
- The `payments.status = 'PENDIENTE'` INSERT value is already correct.

### Additional Drift Note

The `orders` table has no `payment_status` or `paid_at` columns in any local migration. Migration `20261130100000_add_staff_roles.sql` adds them with `IF NOT EXISTS` guards. These columns are confirmed to exist in production based on their usage in `finalize_customer_purchase` (which SELECTs `o.payment_status` and `o.paid_at`) and the TypeScript type definitions.

---

## Corte 7A — Task 13 RLS Assumptions and Caveats (2026-11-30)

The following assumptions apply to `supabase/migrations/20261130120000_rls_policies.sql`:

- If `payment_status` enum in production uses `PENDIENTE/APROBADO` instead of `AWAITING_PAYMENT/PAID`, the `orders_customer_read_own` policy is unaffected (it doesn't filter by payment_status).
- If RLS is already enabled on some tables in production, running `ENABLE ROW LEVEL SECURITY` again is idempotent.
- The `create_order_with_items` and `finalize_customer_purchase` RPCs are `SECURITY DEFINER` and bypass RLS — they remain safe.

---

## Corte 7A — Test and Build Results

Actual verification output is in `docs/SECURITY_TEST_RESULTS.md`.
Summary: lint 0 errors, tsc clean, Vitest 23/23 passed, build successful, Playwright 10 live / 6 skipped / 0 failed.

---

## Corte 7A — Confirmed Production Schema (2026-11-30)

Schema inspection confirmed by manual query against project `mhqeehkakqaeqbwtlroq`:

| Column | Table | Confirmed Type | Enum Values |
|---|---|---|---|
| `payment_status` | `orders` | `payment_status_type` | `AWAITING_PAYMENT, PAID, CANCELLED` |
| `status` | `payments` | `payment_status` | `PENDIENTE, APROBADO, RECHAZADO, CANCELADO` |
| `paid_at` | `orders` | `timestamptz` | — |
| `paid_by` | `orders` | `uuid` | — |
| `customer_id` | `orders` | `uuid` | — |
| `method` | `payments` | `text` | — |

**`app_role` enum:** Does NOT yet contain `CAJA` — migration `20261130100000` adds it.

**Migration compatibility:**
- Migration `20261130100000`: `payment_status` column ADD is guarded with `IF NOT EXISTS` — safe, column already exists in production.
- Migration `20261130110000`: `process_staff_payment` INSERT uses `payments.status = 'APROBADO'` — matches confirmed `payment_status` enum.
- Migration `20261130110000`: `orders.payment_status = 'PAID'` — matches confirmed `payment_status_type` enum.
- Migration `20261130110000`: guard `NOT IN ('AWAITING_PAYMENT', 'PENDIENTE')` — dual-safe; in production only `AWAITING_PAYMENT` will match (text comparison is safe since `payment_status::text` is used).
- Migration `20261130120000`: RLS policies do not filter by `payment_status` — compatible with both enums.
