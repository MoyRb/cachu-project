# Corte 7E — Driver Panel Completo
**Fecha:** 2026-12-01
**Branch:** feature/v2-security-hardening

---

## Objetivo

Completar el panel de repartidor: asignación de pedidos desde caja, mapa Google Maps en la
vista de órdenes, historial de entregas, y hacer cumplir la propiedad de pedido en las
transiciones de estado del driver.

---

## Commits

| Hash | Descripción |
|---|---|
| `8014a24` | feat(corte-7e): driver assignment API — assign-driver endpoint + ownership enforcement |
| `7ae1bd3` | feat(corte-7e): driver panel — assign from staff, Maps button, history page |
| `8b9ea35` | fix(corte-7e): surface driver email in caja after assignment; add history logout button |

---

## Archivos creados

| Archivo | Descripción |
|---|---|
| `src/app/api/staff/drivers/route.ts` | `GET /api/staff/drivers` — lista repartidores activos (ADMIN/CAJA) |
| `src/app/api/orders/[id]/assign-driver/route.ts` | `PATCH /api/orders/[id]/assign-driver` — asigna/desasigna driver (ADMIN/CAJA) |
| `src/app/api/driver/history/route.ts` | `GET /api/driver/history` — historial 30 días, ENTREGADO, scoped a driver_id |
| `src/components/staff/AssignDriverModal.tsx` | Modal de asignación: fetch drivers, select, PATCH, callback con email |
| `src/app/driver/history/page.tsx` | Página de historial de entregas con logout |
| `tests/unit/api-driver-assignment.test.ts` | 10 unit tests para los 3 nuevos endpoints |

---

## Archivos modificados

| Archivo | Cambio |
|---|---|
| `src/app/driver/orders/page.tsx` | Badge "Asignado a ti", botón Maps, link Historial |
| `src/app/caja/page.tsx` | Columna "Repartidor", botón "Asignar", modal `AssignDriverModal` |
| `tests/e2e/globalSetup.ts` | Fixtures para driver2/customer2, orden 9004, campos en `AuthState` |

---

## Nuevos contratos de API

### GET /api/staff/drivers
- Auth: Bearer JWT con rol ADMIN o CAJA
- Respuesta: `{ drivers: { id: string, email: string, role: 'DRIVER' }[] }`
- Errores: 401 sin token, 403 sin rol ADMIN/CAJA

### PATCH /api/orders/[id]/assign-driver
- Auth: Bearer JWT con rol ADMIN o CAJA
- Body: `{ driver_id: string | null }` (null para desasignar)
- Respuesta: `{ ok: true }`
- Errores: 401, 403, 404 pedido no encontrado, 422 driver_id formato inválido

### GET /api/driver/history
- Auth: Bearer JWT con rol DRIVER o ADMIN
- Respuesta: `{ orders: DeliveryOrder[] }` — pedidos ENTREGADO DELIVERY, 30 días, desc
- DRIVER: solo sus propias entregas (`driver_id = auth.userId`)
- ADMIN: todas las entregas
- Errores: 401, 403

---

## APIs modificadas

### GET /api/driver/orders (modificado en Corte 7C)
- Ahora filtra por `driver_id = auth.userId` cuando el rol es DRIVER
- ADMIN recibe todos los pedidos DELIVERY activos sin filtro

### PATCH /api/driver/orders/[id]/status (modificado)
- Verifica propiedad: si rol es DRIVER y `order.driver_id !== auth.userId` → 403
- En EN_REPARTO: sigue asignando `driver_id = auth.userId`

---

## Máquina de estados del pedido (delivery)

```
LISTO_PARA_ENTREGAR
       |
       | PATCH status=EN_REPARTO (driver asignado)
       v
  EN_REPARTO
       |
       | PATCH status=ENTREGADO
       v
  ENTREGADO
```

Restricciones:
- Solo DRIVER o ADMIN pueden hacer estas transiciones.
- DRIVER solo puede transicionar pedidos donde `driver_id = auth.userId`.
- La asignación de driver_id la realiza ADMIN/CAJA mediante `PATCH /api/orders/[id]/assign-driver`.

---

## Cambios de UI

### Caja (`/caja`)
- Nueva columna "Repartidor" en la tabla de pedidos de hoy: solo visible en filas DELIVERY.
- Muestra email del repartidor asignado (tras asignación en sesión actual) o "Sin repartidor".
- Botón "Asignar" abre `AssignDriverModal`.
- Modal: lista desplegable de drivers activos + opción "Sin repartidor", llama a `assign-driver`, propaga email al estado local tras confirmar.

### Driver orders (`/driver/orders`)
- Badge verde "Asignado a ti" junto al número de pedido.
- Botón "Maps" (solo cuando hay dirección) abre `https://maps.google.com/maps?q=...` en nueva pestaña.
- Link "Historial" → `/driver/history` en la barra superior.

### Driver history (`/driver/history`)
- Lista de entregas completadas: número de pedido, cliente, dirección, total, timestamp.
- Link "Volver" → `/driver/orders`.
- Botón "Cerrar sesión" con `signOut()` → redirige a `/driver/login`.

---

## Resultados de pruebas

### Vitest (suite completa tras Corte 7E)
```
Test Files  7 passed (7)
     Tests  62 passed (62)
  Duration  685ms
```

### Build
`npm run build` — PASS, 0 errores TypeScript.

### TypeScript
`npx tsc --noEmit` — 0 errores.

---

## Notas / Limitaciones conocidas

- La API `/api/orders/today` no devuelve `driver_id` ni `driver_email`. El email del
  repartidor asignado solo aparece en la vista de caja tras realizar una asignación en la
  sesión actual (estado local `assignedDrivers`). El estado persiste en recarga solo si se
  añade el campo a la respuesta del endpoint (mejora pendiente).
