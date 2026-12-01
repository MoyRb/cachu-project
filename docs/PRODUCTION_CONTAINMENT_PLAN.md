# PRODUCTION CONTAINMENT PLAN — Corte 7A
**Fecha:** 2026-11-30
**Rama:** `feature/v2-security-hardening`

---

## 1. Pre-deployment checklist

Completar todos los items antes de hacer merge a `main` y desplegar en producción.

### Base de datos
- [ ] Hacer backup de la base de datos de producción antes de aplicar migraciones
- [ ] Aplicar migraciones en entorno de staging primero (ver sección 2)
- [ ] Verificar que el staging funciona correctamente durante al menos 1 hora
- [ ] Aplicar migraciones en producción en el orden indicado (ver sección 2)
- [ ] Crear la primera cuenta de admin en Supabase Auth (ver STAFF_AUTH_GUIDE.md §1)
- [ ] Verificar que `staff_roles` tiene al menos una fila con `role = 'ADMIN'`

### Vercel — Variables de entorno
- [ ] Agregar `KIOSK_DEVICE_TOKEN` como variable de entorno de servidor (sin `NEXT_PUBLIC_`)
- [ ] Verificar que `SUPABASE_SERVICE_ROLE_KEY` está configurada correctamente
- [ ] Verificar que `CRON_SECRET` está configurada correctamente
- [ ] Eliminar `NEXT_PUBLIC_KITCHEN_PIN_PLANCHA`
- [ ] Eliminar `NEXT_PUBLIC_KITCHEN_PIN_FREIDORA`
- [ ] Eliminar `NEXT_PUBLIC_KITCHEN_PIN_EMPAQUETADO`
- [ ] Eliminar `NEXT_PUBLIC_KITCHEN_PIN_CAJA`

### Código
- [ ] PR de `feature/v2-security-hardening` aprobado con al menos un revisor
- [ ] `npm run lint` — 0 errores
- [ ] `npx tsc --noEmit` — 0 errores
- [ ] `npm run test` — todos los tests pasando
- [ ] `npm run build` — build exitoso

### Comunicación
- [ ] Notificar al equipo de staff que el sistema de login cambia
- [ ] Confirmar que todas las cuentas de staff tienen acceso al nuevo sistema antes del go-live
- [ ] Si hay webhook de Stripe configurado, pausarlo o notificar a Stripe del 410

---

## 2. Orden de aplicación de migraciones

Las migraciones deben aplicarse en orden estrictamente secuencial. Cada migración depende de la anterior.

```
20261130100000_add_staff_roles.sql
        ↓
20261130110000_process_staff_payment.sql
        ↓
20261130120000_rls_policies.sql
```

### Aplicar vía Supabase CLI (método recomendado)

```bash
# Primero en staging
supabase db push --project-ref <staging-project-ref>

# Verificar en staging
# (ver sección 4 — Health verification)

# Luego en producción
supabase db push --project-ref <production-project-ref>
```

### Aplicar vía SQL Editor (si no hay acceso a CLI)

Ejecutar el contenido de cada archivo en el SQL Editor de Supabase, en orden. Verificar que cada query retorna sin errores antes de continuar con la siguiente migración.

1. Contenido de `supabase/migrations/20261130100000_add_staff_roles.sql`
2. Contenido de `supabase/migrations/20261130110000_process_staff_payment.sql`
3. Contenido de `supabase/migrations/20261130120000_rls_policies.sql`

- Migration 20261130110000 is confirmed safe for production: `payments.status` enum is
  `{PENDIENTE, APROBADO, RECHAZADO, CANCELADO}` (confirmed 2026-11-30 against project
  `mhqeehkakqaeqbwtlroq`). The INSERT uses `'APROBADO'` (staff confirms payment on-site).
  No manual edits needed before applying.

---

## 3. Plan de rollback

### Rollback de Vercel (rollback de código — sin impacto en BD)

Restaura el código anterior sin tocar la base de datos. Usar si el problema está en el código de la aplicación.

1. Vercel Dashboard → proyecto → **Deployments**
2. Encontrar el último despliegue estable antes del merge de Corte 7A
3. Clic en los tres puntos → **Promote to Production**
4. El rollback es instantáneo

### Rollback de base de datos

Usar solo si las migraciones causan problemas en producción. Ejecutar en el SQL Editor de Supabase en orden inverso:

#### Revertir migración 20261130120000 (RLS policies)
```sql
-- Deshabilitar RLS y eliminar políticas
-- (ver el archivo de migración para la lista completa de políticas a eliminar)
ALTER TABLE public.products DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_order_history DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_accounts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_ledger DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments DISABLE ROW LEVEL SECURITY;
```

#### Revertir migración 20261130110000 (process_staff_payment RPC)
```sql
DROP FUNCTION IF EXISTS public.process_staff_payment(uuid, numeric, text, uuid);
```

#### Revertir migración 20261130100000 (staff_roles, paid_by)
```sql
ALTER TABLE public.payments DROP COLUMN IF EXISTS paid_by;
DROP TABLE IF EXISTS public.staff_roles;
-- NOTA: DROP VALUE en enums no está soportado en PostgreSQL < 14.
-- Si la versión de Supabase es >= 14:
--   ALTER TYPE app_role DROP VALUE IF EXISTS 'CAJA';
-- Si no, dejar el valor en el enum no causa problemas de funcionamiento en las tablas existentes.
```

### Restaurar variables de entorno anteriores

Si se revierte el código a la versión anterior a Corte 7A y las estaciones de cocina usaban PINs:

1. Vercel Dashboard → Settings → Environment Variables
2. Agregar con sus valores originales:
   - `NEXT_PUBLIC_KITCHEN_PIN_PLANCHA`
   - `NEXT_PUBLIC_KITCHEN_PIN_FREIDORA`
   - `NEXT_PUBLIC_KITCHEN_PIN_EMPAQUETADO`
   - `NEXT_PUBLIC_KITCHEN_PIN_CAJA`
3. Triggear un nuevo despliegue

---

## 4. Verificación de salud post-despliegue

Ejecutar estas verificaciones inmediatamente después de cada despliegue en producción.

### Health checks básicos

```bash
# 1. Servidor responde
curl -f https://<production-domain>/api/health
# Esperado: 200 OK

# 2. Cron retorna 410 (desactivado intencionalmente)
curl -s -o /dev/null -w "%{http_code}" \
  https://<production-domain>/api/cron/cleanup-orders
# Esperado: 410

# 3. Webhook retorna 410 (desactivado intencionalmente)
curl -s -o /dev/null -w "%{http_code}" \
  -X POST https://<production-domain>/api/payments/webhook \
  -H "Content-Type: application/json" \
  -d '{}'
# Esperado: 410

# 4. /api/payments sin auth retorna 401
curl -s -o /dev/null -w "%{http_code}" \
  -X POST https://<production-domain>/api/payments \
  -H "Content-Type: application/json" \
  -d '{"orderId":"test","amount":100}'
# Esperado: 401

# 5. /api/orders sin auth retorna 401
curl -s -o /dev/null -w "%{http_code}" \
  https://<production-domain>/api/orders
# Esperado: 401
```

### Verificación funcional (requiere cuenta de staff)

1. Navegar a `https://<production-domain>/staff/login`
2. Iniciar sesión con las credenciales del admin creado en el pre-deployment checklist
3. Verificar que redirige correctamente a la vista de staff
4. Desde la caja, procesar un pedido de prueba
5. Verificar que el pedido aparece en las pantallas de cocina

### Verificación de base de datos

```sql
-- Verificar que staff_roles tiene la primera cuenta admin
SELECT user_id, role, is_active FROM public.staff_roles WHERE role = 'ADMIN';

-- Verificar que RLS está activo en tablas críticas
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
AND tablename IN ('products', 'orders', 'payments', 'staff_roles');
```

---

## 5. Retiro de despliegues antiguos

Según el DEPLOYMENT_PLAN.md, existen despliegues separados en Vercel para diferentes configuraciones. Después de validar el tráfico en producción con la nueva versión:

### Despliegues a retirar

| Proyecto Vercel | Alias | Cuando retirar |
|---|---|---|
| `cachu-project-bzv2` | (ver DEPLOYMENT_PLAN.md) | Después de 48h de tráfico estable en producción |
| `cachu-project-531p` | (ver DEPLOYMENT_PLAN.md) | Después de 48h de tráfico estable en producción |

### Procedimiento de retiro

1. Verificar en los logs de Vercel que no hay tráfico activo al proyecto a retirar
2. En el Vercel Dashboard → proyecto → Settings → hacer el proyecto privado (no eliminar aún)
3. Esperar 24h adicionales monitoreando alertas
4. Si no hay incidentes, eliminar el proyecto desde Settings → Delete Project
5. Eliminar las variables de entorno asociadas de cualquier sistema de secretos

> **Nota:** La separación completa de proyectos (cachu-staff, cachu-kiosk, cachu-customer, cachu-driver) está planificada para Corte 8A. El retiro de despliegues debe coordinarse con ese trabajo.

---

## 6. Monitoreo post-despliegue

### Alertas críticas a monitorear en las primeras 24h

| Alerta | Umbral | Acción |
|---|---|---|
| Errores 500 en `/api/payments` | > 0 en 5 minutos | Revisar logs, considerar rollback |
| Errores 403 masivos en rutas de staff | > 10 en 1 minuto | Verificar que `staff_roles` tiene las cuentas correctas |
| Errores 401 en estaciones de cocina | > 5 en 1 minuto | Verificar que las cuentas de estación tienen sesión activa |
| Build failures en Vercel | Cualquiera | Revisar logs de build, no promover a producción |

### Logs de Vercel a revisar

- Function logs de `/api/payments` — verificar que los pagos se procesan correctamente
- Function logs de `/api/orders` — verificar que las órdenes se crean y actualizan
- Edge middleware logs — verificar que las redirecciones de staff funcionan
