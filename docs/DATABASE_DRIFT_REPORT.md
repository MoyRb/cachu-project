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
