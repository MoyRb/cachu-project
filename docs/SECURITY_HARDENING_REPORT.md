# SECURITY HARDENING REPORT — Corte 7A
**Fecha:** 2026-11-30
**Rama:** `feature/v2-security-hardening`

---

## Vulnerabilidades resueltas

### CRITICAL-1 — Cabeceras `x-role` / `x-user-id` falsificables
**Riesgo:** Cualquier cliente podía enviar `x-role: ADMIN` y obtener acceso total a todas las APIs protegidas.
**Solución:** Se eliminó `getAuthContext` y se reemplazó con `getStaffContext` en `src/lib/staff-auth.ts`. Ahora todas las API routes de staff extraen el Bearer token del header `Authorization`, lo validan con `supabase.auth.getUser(token)`, y verifican la tabla `staff_roles` en la base de datos.
**Archivos:** `src/lib/staff-auth.ts`, `src/app/api/orders/route.ts`, `src/app/api/orders/[id]/route.ts`, `src/app/api/orders/[id]/printed/route.ts`, `src/app/api/orders/[id]/ticket/route.ts`, `src/app/api/orders/today/route.ts`, `src/app/api/order-items/[id]/route.ts`
**Commit:** `fc4c395`

### CRITICAL-2 — `/api/payments` sin autenticación
**Riesgo:** Cualquier cliente podía registrar pagos con cualquier monto sin autenticación.
**Solución:** El endpoint ahora requiere JWT de staff con rol ADMIN o CAJA. Además valida el monto contra el total calculado en servidor (no confía en el monto enviado por el cliente).
**Archivos:** `src/app/api/payments/route.ts`
**Commit:** `598ecb2`

### CRITICAL-3 — `/api/payments/webhook` sin verificación HMAC
**Riesgo:** Cualquier actor externo podía disparar el webhook con body arbitrario y modificar el estado de pagos.
**Solución:** El endpoint retorna 410 Gone. La reactivación requiere implementar verificación HMAC con `STRIPE_WEBHOOK_SECRET` antes de re-habilitar.
**Archivos:** `src/app/api/payments/webhook/route.ts`
**Commit:** `e497d4c`

### CRITICAL-4 — Cron eliminaba todos los pedidos >1h sin filtro de estado
**Riesgo:** El job podía eliminar pedidos en estados activos (AWAITING_PAYMENT, PREPARING, READY) si tardaban más de 1 hora, causando pérdida de datos operativos.
**Solución:** El endpoint retorna 410 Gone. La reactivación requiere agregar el filtro de estado (`WHERE status = 'ABANDONED'`) antes de re-habilitar.
**Archivos:** `src/app/api/cron/cleanup-orders/route.ts`
**Commit:** `e497d4c`

### HIGH-1 — PINs de cocina en variables `NEXT_PUBLIC_*`
**Riesgo:** `NEXT_PUBLIC_KITCHEN_PIN_*` exponía los PINs en el bundle del cliente (JavaScript descargado por cualquier navegador).
**Solución:** Se eliminó el modal de PIN de la pantalla de cocina. Las estaciones usan Supabase Auth real con cuentas dedicadas por estación.
**Archivos:** `src/app/cocina/page.tsx`, `src/hooks/useKitchenRole.ts`, `src/hooks/useCajaSession.ts`
**Commits:** `0e26f9e`, `7980a8c`

### HIGH-2 — `userId` hardcodeado en código fuente
**Riesgo:** Un userId fijo en el código fuente permitía suplantar una identidad específica sin credenciales.
**Solución:** El `userId` ahora siempre proviene del JWT validado en servidor. No hay valores hardcodeados.
**Commits:** `0e26f9e`, `7980a8c`

---

## Vulnerabilidades pendientes

### MEDIUM-1 — RLS habilitado pero pendiente de aplicar en producción
Las migraciones `20261130120000_rls_policies.sql` están listas localmente. Las políticas RLS para `products`, `orders`, `customer_order_history`, `loyalty_accounts`, `loyalty_ledger`, y `payments` aún no están aplicadas en la base de datos de producción. Pendiente autorización de despliegue.

### MEDIUM-2 — Webhook de pagos desactivado (410)
El webhook de Stripe permanece desactivado. Requiere implementar verificación HMAC con `STRIPE_WEBHOOK_SECRET` para reactivarse de forma segura.

### MEDIUM-3 — Cron de limpieza desactivado (410)
El cron de limpieza de pedidos permanece desactivado. Requiere agregar filtro de estado antes de reactivarse.

### LOW-1 — `NEXT_PUBLIC_APP_MODE` aún controla lógica de UI
La variable `NEXT_PUBLIC_APP_MODE` todavía se usa en componentes de UI para condicionar comportamiento. No es un riesgo de autenticación (la auth real está en servidor), pero sería mejor migrar a detección por ruta en Corte 8A.

### LOW-2 — Tabla `users` (IDs 1-4) legada
La tabla `public.users` con IDs numéricos del diseño original permanece para no romper FKs existentes. Se planea eliminar en Corte 8A junto con la separación de proyectos Vercel.

---

## Archivos modificados

### Nuevos archivos
| Archivo | Descripción |
|---|---|
| `src/lib/staff-auth.ts` | `StaffAuthError`, `getStaffContext`, `ensureStaffRole` |
| `src/lib/kiosk-auth.ts` | `validateKioskRequest` (KIOSK_DEVICE_TOKEN) |
| `src/hooks/useStaffSession.ts` | React hook con Supabase Auth para staff |
| `src/app/staff/login/page.tsx` | Página de login para staff |
| `src/app/staff/layout.tsx` | Layout de rutas de staff |
| `src/app/api/staff/me/route.ts` | `GET /api/staff/me` → `{role, userId}` |
| `tests/unit/staff-auth.test.ts` | Tests unitarios para staff-auth |
| `tests/unit/api-orders.test.ts` | Tests unitarios para /api/orders |
| `tests/unit/api-payments.test.ts` | Tests unitarios para /api/payments |
| `tests/unit/api-cron-webhook.test.ts` | Tests unitarios para cron y webhook |
| `tests/e2e/security.spec.ts` | Suite E2E de seguridad con Playwright |
| `tests/helpers/mock-supabase.ts` | Helper de mocks para tests |
| `vitest.config.ts` | Configuración de Vitest |
| `playwright.config.ts` | Configuración de Playwright |

### Migraciones creadas
| Archivo | Descripción |
|---|---|
| `supabase/migrations/20261130100000_add_staff_roles.sql` | Tabla `staff_roles`, enum `app_role`, columna `paid_by` en payments |
| `supabase/migrations/20261130110000_process_staff_payment.sql` | RPC `process_staff_payment` |
| `supabase/migrations/20261130120000_rls_policies.sql` | Políticas RLS para todas las tablas |

### Archivos API modificados
- `src/app/api/orders/route.ts`
- `src/app/api/orders/[id]/route.ts`
- `src/app/api/orders/[id]/printed/route.ts`
- `src/app/api/orders/[id]/ticket/route.ts`
- `src/app/api/orders/today/route.ts`
- `src/app/api/order-items/[id]/route.ts`
- `src/app/api/payments/route.ts`
- `src/app/api/payments/webhook/route.ts`
- `src/app/api/cron/cleanup-orders/route.ts`

### Archivos de frontend modificados
- `src/app/cocina/page.tsx` — eliminado modal de PIN
- `src/app/cocina/empaquetado/page.tsx`
- `src/app/cocina/freidora/page.tsx`
- `src/app/cocina/plancha/page.tsx`
- `src/app/caja/page.tsx`
- `src/hooks/useKitchenRole.ts`
- `src/hooks/useCajaSession.ts`
- `src/hooks/useAwaitingPaymentCount.ts`
- `src/lib/kitchen/fetch.ts` — usa Bearer token en lugar de x-role
- `src/middleware.ts` — redirige rutas de staff sin sesión a /staff/login

---

## Variables de entorno

### Variables nuevas requeridas
| Variable | Descripción | Ámbito |
|---|---|---|
| `KIOSK_DEVICE_TOKEN` | Token secreto para autenticar el dispositivo kiosco | Servidor únicamente (sin `NEXT_PUBLIC_`) |

### Variables eliminadas
| Variable | Motivo |
|---|---|
| `NEXT_PUBLIC_KITCHEN_PIN_PLANCHA` | PINs en bundle del cliente — eliminados |
| `NEXT_PUBLIC_KITCHEN_PIN_FREIDORA` | PINs en bundle del cliente — eliminados |
| `NEXT_PUBLIC_KITCHEN_PIN_EMPAQUETADO` | PINs en bundle del cliente — eliminados |
| `NEXT_PUBLIC_KITCHEN_PIN_CAJA` | PINs en bundle del cliente — eliminados |

### Variables existentes retenidas
| Variable | Descripción |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Clave de servicio para bypass de RLS en server-side |
| `CRON_SECRET` | Secret para autenticar llamadas al cron job |
| `NEXT_PUBLIC_SUPABASE_URL` | URL pública de Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave anónima de Supabase |

---

## Limitaciones conocidas

1. **Las migraciones no están aplicadas en producción.** Todo el hardening de base de datos (staff_roles, RLS, process_staff_payment) está listo localmente pero pendiente de autorización de despliegue.

2. **Sin primera cuenta admin.** El sistema de staff_roles requiere que un administrador cree la primera cuenta manualmente en Supabase Dashboard. Hasta que esto ocurra, las rutas de staff protegidas serán inaccesibles.

3. **E2E tests requieren servidor corriendo.** Los tests Playwright (`npm run test:e2e`) requieren que el servidor Next.js esté levantado en `http://localhost:3000`. El timeout actual es de 60 segundos en el config de CI. En la ejecución local sin servidor activo, los tests fallan por timeout al intentar levantar el servidor.

4. **Webhook y cron en 410.** Ambos endpoints retornan 410 Gone. Esto puede afectar integraciones existentes con Stripe si las hubiera configuradas. Se debe notificar a Stripe para actualizar o suspender el webhook endpoint antes del despliegue.

5. **Separación de proyectos Vercel pendiente.** La arquitectura V2 contempla cuatro proyectos Vercel independientes. Corte 7A aplica el hardening sobre el proyecto monolítico actual. La separación se planea para Corte 8A.
