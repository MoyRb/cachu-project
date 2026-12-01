# Corte 7C — Separación de Aplicaciones
**Fecha:** 2026-12-01
**Branch:** feature/v2-security-hardening

---

## Objetivo

Separar la aplicación en 4 modos independientes usando el mismo repositorio y base de datos:
- `customer` — portal de clientes
- `kiosk` — terminal de pedidos
- `staff` — cajero, admin, cocina
- `driver` — acceso exclusivo para repartidores

---

## Archivos creados / modificados

### Nuevos

| Archivo | Descripción |
|---|---|
| `src/lib/app-mode.ts` | Funciones puras para aislamiento de modos (testables sin Next.js) |
| `src/app/driver/page.tsx` | Raíz del modo driver — redirige a `/driver/orders` |
| `src/app/driver/login/page.tsx` | Login de repartidor con Supabase Auth |
| `src/app/driver/orders/page.tsx` | Lista de pedidos de entrega con acciones de estado |
| `src/app/api/driver/orders/route.ts` | `GET /api/driver/orders` — requiere rol DRIVER o ADMIN |
| `src/app/api/driver/orders/[id]/status/route.ts` | `PATCH` — actualiza a EN_REPARTO / ENTREGADO |
| `supabase/migrations/20270101000000_add_driver_role.sql` | Enum DRIVER en app_role, columna driver_id en orders |
| `tests/unit/middleware-isolation.test.ts` | 27 tests unitarios para `isAllowedForMode`, `isStaffProtectedPath`, `isDriverProtectedPath` |
| `tests/e2e/app-isolation.spec.ts` | 8 tests E2E para rutas driver (auth, roles, transiciones de estado) |

### Modificados

| Archivo | Cambio |
|---|---|
| `src/middleware.ts` | Reescrito: aislamiento de modos, gate de autenticación staff y driver |
| `src/app/manifest.ts` | 4 manifests PWA independientes por modo |
| `src/lib/staff-auth.ts` | Tipo `StaffRole` incluye `'DRIVER'` |
| `tests/e2e/globalSetup.ts` | Usuario driver (`e2e-driver@test.cachu`), staff_role DRIVER, orden de entrega 9003 |
| `docs/DEPLOYMENT_PLAN.md` | Rutas driver actualizadas al estado implementado |

---

## Funciones exportadas: `src/lib/app-mode.ts`

```typescript
isValidMode(mode: string): mode is AppMode
isAllowedForMode(pathname: string, mode: AppMode): boolean
isStaffProtectedPath(pathname: string): boolean
isDriverProtectedPath(pathname: string): boolean
```

Lógica de allow-list por modo:
- **customer**: `/`, `/cliente*`, `/staff/login`, `/api/orders*`, `/api/auth*`
- **kiosk**: `/`, `/kiosco*`, `/api/orders*`, `/api/kiosk*`
- **staff**: todo (auth por route handler)
- **driver**: `/`, `/driver*`, `/api/driver*`

---

## API driver: contratos

### `GET /api/driver/orders`
- Auth: Bearer JWT con rol DRIVER o ADMIN
- Respuesta: `{ orders: DeliveryOrder[] }` (solo pedidos DELIVERY en LISTO_PARA_ENTREGAR / EN_REPARTO)
- Errores: 401 sin token, 403 sin rol driver

### `PATCH /api/driver/orders/:id/status`
- Auth: Bearer JWT con rol DRIVER o ADMIN
- Body: `{ status: 'EN_REPARTO' | 'ENTREGADO' }`
- En EN_REPARTO: asigna `driver_id = auth.userId` al pedido
- Errores: 400 estado inválido, 404 pedido no encontrado, 400 pedido no es DELIVERY

---

## Resultados de pruebas

```
Test Files  5 passed (5)
     Tests  41 passed (41)   ← incluye 14 nuevos de middleware-isolation
  Duration  498ms
```

Build: `npm run build` — PASS, sin errores TypeScript.

---

## Manifests PWA por modo

| Modo | name | short_name | start_url | display | theme_color |
|---|---|---|---|---|---|
| customer | CACHUBURGER | CACHUBURGER | /cliente | standalone | #111111 |
| kiosk | CACHUBURGER Kiosco | Kiosco | /kiosco | fullscreen | #111111 |
| staff | CACHUBURGER Staff | Staff | /caja | standalone | #1a1a2e |
| driver | CACHUBURGER Driver | Driver | /driver/orders | standalone | #0d4f3c |

---

## Migración de base de datos

`20270101000000_add_driver_role.sql`:
```sql
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'DRIVER';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS driver_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_orders_driver_id ON public.orders(driver_id);
```

Pendiente de aplicar en producción junto con las migraciones de Corte 7A.

---

## Notas de despliegue

Para el proyecto `cachu-driver` en Vercel, variables requeridas:
```
NEXT_PUBLIC_APP_MODE=driver
NEXT_PUBLIC_SUPABASE_URL=<url>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
```

Ver `docs/DEPLOYMENT_PLAN.md` §3 y §4 para configuración completa.
