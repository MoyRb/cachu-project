# CACHUBURGER — Arquitectura V2
**Corte 6A — 2026-11-30**

> Documento de diseño. No implementado todavía.

---

## 1. Visión general

La arquitectura V1 es un único despliegue Next.js que usa `NEXT_PUBLIC_APP_MODE`
para distinguir entre contextos de uso. El sistema comparte código, rutas y, en
muchos casos, lógica de autenticación entre clientes, kiosco, staff y repartidores.

La arquitectura V2 separa estos cuatro contextos en **cuatro proyectos Vercel
independientes** con variables de entorno distintas, restricciones de rutas por
proyecto, y un modelo de autenticación verificado en servidor para cada modo.

---

## 2. Cuatro modos de aplicación

| Modo | Proyecto Vercel | Usuarios | Autenticación |
|---|---|---|---|
| `customer` | cachu-customer | Clientes registrados | Supabase Auth (email técnico + password) |
| `kiosk` | cachu-kiosk | Terminal de punto de venta | Device token (variable de entorno por dispositivo) |
| `staff` | cachu-staff | Cajero, cocina, plancha, freidora, empaquetado, admin | Supabase Auth (cuenta staff) + rol en `user_metadata` |
| `driver` | cachu-driver | Repartidores | Supabase Auth (cuenta driver) + rol en `user_metadata` |

---

## 3. Autenticación y autorización

### 3.1 Clientes (APP_MODE=customer)

Los clientes ya usan Supabase Auth con email técnico interno
(`username@clientes.cachu.invalid`). Este flujo se conserva sin cambios.

**Validación servidor:**
- El API route `POST /api/orders` detecta Bearer token en el header `Authorization`.
- Llama a `supabase.auth.getUser(token)` para validar el JWT.
- El `customer_id` siempre viene del token validado, nunca del body.

**Cambio requerido:** los clientes solo deben poder acceder a rutas bajo `/cliente/*`
y `/api/customer/*`. El middleware debe rechazar acceso a `/caja`, `/cocina`, y
cualquier API de staff.

### 3.2 Kiosco (APP_MODE=kiosk)

El kiosco opera de forma anónima sin identificación individual. Para prevenir
que un dispositivo no autorizado actúe como kiosco:

**Propuesta:**
1. Agregar variable de entorno `KIOSK_DEVICE_TOKEN` al proyecto cachu-kiosk.
2. El middleware verifica que las solicitudes provienen de este proyecto via
   una cabecera interna `x-app-mode: kiosk` firmada con dicho token.
3. En el servidor, `APP_MODE` es `kiosk` — la variable de entorno del servidor
   (no `NEXT_PUBLIC_`) controla el modo real. El cliente solo puede pedir
   DINEIN y TAKEOUT; DELIVERY está bloqueado a nivel de servidor.

**El kiosco no debe poder:**
- Acceder a `/api/orders/today` (resumen financiero).
- Acceder a `/api/orders` con GET (listar todos los pedidos).
- Registrar pagos.

### 3.3 Staff (APP_MODE=staff)

Este es el cambio más significativo respecto a V1.

**Problema actual:** `x-role` y `x-user-id` son cabeceras falsificables.

**Solución propuesta:**

1. Crear cuentas de staff en Supabase Auth con emails reales del negocio
   (ej. `caja@cachuburger.com`, `plancha@cachuburger.com`).

2. Al crear la cuenta, registrar el rol en `user_metadata`:
   ```json
   { "role": "ADMIN", "staff": true }
   ```

3. Crear tabla `staff_roles` en Supabase:
   ```sql
   CREATE TABLE public.staff_roles (
     user_id  uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
     role     app_role NOT NULL,
     is_active boolean NOT NULL DEFAULT true,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   ```

4. En el servidor, reemplazar `getAuthContext` por `getStaffContext`:
   ```ts
   async function getStaffContext(request: NextRequest) {
     const token = extractBearerToken(request);
     const { data: { user } } = await supabase.auth.getUser(token);
     const { data: staffRole } = await supabase
       .from('staff_roles')
       .select('role, is_active')
       .eq('user_id', user.id)
       .single();
     if (!staffRole?.is_active) throw new Error('Forbidden');
     return { role: staffRole.role, userId: user.id };
   }
   ```

5. El frontend de staff usa `supabaseBrowser.auth.signInWithPassword()`
   igual que los clientes, pero navega a rutas de staff después del login.

6. El rol NO puede ser modificado desde el frontend. Solo un administrador
   con acceso directo a Supabase puede modificar `staff_roles`.

**Estaciones de cocina:** en lugar de PINs de estación, cada cocinero inicia
sesión con su propia cuenta. Las estaciones de trabajo pueden tener una cuenta
de servicio fija por estación si se prefiere un flujo sin login individual
(ej. `plancha@cachuburger.com`), pero la contraseña vive en el servidor, no
en `NEXT_PUBLIC_*`.

### Decisiones de implementación — Corte 7A

Las siguientes decisiones de diseño se tomaron durante la implementación de Corte 7A y difieren o complementan la propuesta original de esta sección.

#### `StaffAuthError` con `statusCode`

La autenticación de staff usa una clase de error especializada definida en `src/lib/staff-auth.ts`:

```ts
export class StaffAuthError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 401 | 403
  ) {
    super(message);
    this.name = 'StaffAuthError';
  }
}
```

El `statusCode` permite a las API routes distinguir entre "no autenticado" (401 — no hay token o el token es inválido) y "no autorizado" (403 — el token es válido pero el rol no tiene permiso o `is_active = false`). La función `ensureStaffRole(request, roles)` lanza `StaffAuthError` y las API routes hacen catch para retornar la respuesta HTTP correcta.

#### Estructura de la tabla `staff_roles`

La implementación usa exactamente la estructura propuesta en §3.3, con un ajuste: el enum `app_role` se creó con los valores `ADMIN`, `COCINA`, y `CAJA` (en lugar de solo `ADMIN` y `COCINA` como se mencionaba originalmente):

```sql
CREATE TYPE public.app_role AS ENUM ('ADMIN', 'COCINA', 'CAJA');

CREATE TABLE public.staff_roles (
  user_id   uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role      app_role NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

El rol `CAJA` se agregó para distinguir a los cajeros de los cocineros, dado que el cajero necesita acceso a `/api/payments` (registro de pagos) y los cocineros no.

#### RPC `process_staff_payment`

En lugar de que la API route maneje directamente la escritura en `payments`, se implementó una RPC en PostgreSQL (`process_staff_payment`) que encapsula:
1. Verificar que el pedido existe y está en estado `AWAITING_PAYMENT`
2. Calcular el total del lado del servidor (suma de `order_items`)
3. Validar que el monto recibido coincide con el total calculado (tolerancia de ±0.01)
4. Insertar en `payments` y actualizar el estado del pedido a `PAID` en una transacción atómica

Esto elimina race conditions y asegura que el monto nunca puede ser manipulado desde el cliente.

#### Hook `useStaffSession`

El hook `src/hooks/useStaffSession.ts` expone:

```ts
interface StaffSession {
  session: Session | null;
  role: string | null;
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}
```

El hook llama a `GET /api/staff/me` después de iniciar sesión para obtener el rol desde la tabla `staff_roles` (no desde el JWT). Esto asegura que si un rol cambia en la base de datos, el frontend refleja el cambio en la próxima carga de sesión, sin depender de los claims del JWT.

#### Middleware de staff

El middleware en `src/middleware.ts` redirige a `/staff/login` cualquier solicitud a rutas bajo `/caja`, `/cocina`, y `/staff` que no tenga una sesión de Supabase Auth activa. La verificación usa `@supabase/ssr` para leer la sesión desde las cookies sin un round-trip a la base de datos en cada solicitud.

### 3.4 Repartidores (APP_MODE=driver)

1. Crear cuentas de repartidor en Supabase Auth.
2. Tabla `driver_profiles`:
   ```sql
   CREATE TABLE public.driver_profiles (
     user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
     name       text NOT NULL,
     phone      text,
     is_active  boolean NOT NULL DEFAULT true,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   ```
3. El repartidor inicia sesión con `signInWithPassword`.
4. El JWT verificado en servidor otorga acceso a pedidos asignados.
5. El repartidor solo puede ver y actualizar sus propios pedidos asignados.
6. La ubicación GPS se envía a `driver_locations` (ver DELIVERY_TRACKING_PLAN.md).

---

## 4. Validación de APP_MODE en servidor

**Problema actual:** `APP_MODE` se lee de `NEXT_PUBLIC_APP_MODE` en el middleware,
que es una variable del bundle del cliente. Un atacante puede ignorar el modo del
cliente y llamar directamente a las APIs.

**Solución:** leer `APP_MODE` como variable de entorno de servidor (sin `NEXT_PUBLIC_`)
en las API routes críticas:

```ts
// src/lib/app-mode.ts (servidor únicamente)
export function getServerAppMode(): 'customer' | 'kiosk' | 'staff' | 'driver' {
  const mode = process.env.APP_MODE?.trim();
  if (['customer', 'kiosk', 'staff', 'driver'].includes(mode ?? '')) {
    return mode as 'customer' | 'kiosk' | 'staff' | 'driver';
  }
  return 'customer'; // fallback seguro
}
```

Cada proyecto Vercel tiene su propia variable `APP_MODE` (sin `NEXT_PUBLIC_`).
El middleware puede leer una variable `NEXT_PUBLIC_APP_MODE` solo para lógica
de UI; la autorización real siempre usa la variable de servidor.

---

## 5. Cambios necesarios en Supabase

### 5.1 Tablas nuevas

```sql
-- Staff
CREATE TABLE public.staff_roles (
  user_id   uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role      app_role NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Repartidores
CREATE TABLE public.driver_profiles (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name       text NOT NULL,
  phone      text,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Asignación de repartidores a pedidos
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS assigned_driver_id uuid NULL
    REFERENCES auth.users(id) ON DELETE SET NULL;
```

### 5.2 Políticas RLS requeridas

Ninguna tabla tiene RLS actualmente. Es necesario habilitar y definir políticas
para al menos las tablas accesibles con la clave anon:

**`orders`:**
- Clientes: SELECT solo sus propios pedidos (`customer_id = auth.uid()`).
- Kiosco: INSERT únicamente, sin SELECT.
- Staff: acceso total via service role (bypass RLS).
- Driver: SELECT solo pedidos asignados (`assigned_driver_id = auth.uid()`).

**`order_items`:** acceso derivado del pedido padre.

**`loyalty_accounts`:** SELECT solo la cuenta del propio usuario.

**`customer_order_history`:** SELECT solo los registros del propio `customer_id`.

**`products`:** SELECT público (todos pueden ver el menú).

**`categories`:** SELECT público.

**`payments`:** solo service role (staff); nunca accesible con anon key.

**`staff_roles`:** solo service role.

**`driver_profiles`:** SELECT solo el propio perfil.

### 5.3 Función `create_order_with_items` — corrección de firma

La función actual retorna `bigint`. El código API espera un objeto
`{ order_id, order_number }`. Se debe corregir la función para retornar
un tipo compuesto o una tabla con esos dos campos. La migración nueva debe
reemplazar la existente con `CREATE OR REPLACE FUNCTION`.

### 5.4 Corrección de enum `payment_status`

Verificar en la BD real si el enum es `('PENDIENTE','APROBADO','RECHAZADO','CANCELADO')`
o `('AWAITING_PAYMENT','PAID','CANCELLED')`. Crear una migración que sincronice
el enum con el código o viceversa, según lo que esté en producción.

---

## 6. Separación de rutas por modo

### customer
- Acceso: `/`, `/cliente/*`, `/kiosco` (para hacer pedidos), `/api/customer/*`, `POST /api/orders`
- Bloqueado: `/caja`, `/cocina`, `/api/orders GET`, `/api/orders/today`, `/api/payments`

### kiosk
- Acceso: `/kiosco`, `POST /api/orders` (solo DINEIN/TAKEOUT)
- Bloqueado: todo lo demás

### staff
- Acceso: `/caja`, `/cocina/*`, `/api/orders/*`, `/api/payments`, `/api/order-items/*`, `/api/orders/today`
- Bloqueado: `/cliente/*`, `/kiosco` (opcional mostrar menú)

### driver
- Acceso: `/driver/*` (rutas nuevas), `GET /api/driver/orders`, `PATCH /api/driver/orders/[id]/status`, `POST /api/driver/location`
- Bloqueado: todo lo demás

---

## 7. Manifests independientes por modo

La versión V1 tiene un único `manifest.ts` con `start_url: "/kiosco"`. En V2 cada
proyecto genera su propio manifest:

| Proyecto | name | start_url | display |
|---|---|---|---|
| cachu-customer | Cachu Burger | /cliente | standalone |
| cachu-kiosk | Cachu Kiosco | /kiosco | fullscreen |
| cachu-staff | Cachu Staff | /cocina | standalone |
| cachu-driver | Cachu Repartidor | /driver | standalone |

---

## 8. Estrategia de migración sin pérdida de datos

1. **No eliminar cuentas de clientes existentes** — las cuentas en Supabase Auth
   con email `*@clientes.cachu.invalid` son la fuente de verdad de los clientes.
   No se tocan.

2. **Tabla `users` existente** — la tabla `public.users` con IDs 1-4 es un
   vestigio del diseño original. Se reemplaza por `staff_roles` vinculada a
   Supabase Auth real. La tabla `users` se mantiene para no romper FKs
   hasta que se complete la migración.

3. **Historial de pedidos** — `customer_order_history` es independiente de
   `orders` (sin FK) y sobrevive a la migración sin cambios.

4. **Puntos de lealtad** — `loyalty_accounts` y `loyalty_ledger` se mantienen
   intactos. Los puntos de clientes no se ven afectados.

5. **Pedidos operativos** — el modelo de `orders` y `order_items` no cambia en
   la migración de autenticación. Se agregan columnas nullable.

---

## 9. Plan de implementación por cortes

| Corte | Descripción | Prerequisito |
|---|---|---|
| 7A | Contención: filtrar cron, bloquear webhook, agregar auth a `/api/payments` | Corte 6A aprobado |
| 7B | Enum `payment_status`, firma RPC `create_order_with_items` | 7A |
| 7C | RLS básico en tablas (products, orders por customer_id) | 7B |
| 7D | Tabla `staff_roles`, cuentas de staff en Supabase Auth, reemplazar `getAuthContext` | 7C |
| 7E | Proyecto `cachu-staff` en Vercel, variables de entorno, middleware de staff | 7D |
| 7F | Proyecto `cachu-customer` separado de `cachu-kiosk`, manifests independientes | 7D |
| 7G | Tabla `driver_profiles`, rutas `/driver/*`, asignación de pedidos | 7E |
| 7H | Seguimiento GPS (ver DELIVERY_TRACKING_PLAN.md) | 7G |
