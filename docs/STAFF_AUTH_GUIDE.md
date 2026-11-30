# STAFF AUTH GUIDE — Corte 7A
**Autenticación de staff con Supabase Auth + tabla `staff_roles`**

---

## 1. Bootstrap — Primera cuenta admin

La primera cuenta admin debe crearse manualmente porque no hay otra cuenta con privilegios para hacerlo desde la aplicación.

### Paso 1: Crear el usuario en Supabase Auth

1. Ir al Supabase Dashboard → proyecto de producción.
2. En el menú lateral: **Authentication** → **Users**.
3. Hacer clic en **Invite user** (o **Add user** dependiendo de la versión del dashboard).
4. Ingresar el email del administrador (ej. `admin@cachuburger.com`) y una contraseña temporal.
5. Copiar el `UUID` del usuario recién creado (columna **User UID**).

### Paso 2: Registrar el rol en `staff_roles`

Abrir el **SQL Editor** en el Supabase Dashboard y ejecutar:

```sql
INSERT INTO public.staff_roles (user_id, role)
VALUES ('<uuid-del-admin>', 'ADMIN');
```

Reemplazar `<uuid-del-admin>` con el UUID copiado en el paso anterior.

### Paso 3: Verificar

```sql
SELECT user_id, role, is_active, created_at
FROM public.staff_roles
WHERE role = 'ADMIN';
```

Debe aparecer una fila con `is_active = true`.

---

## 2. Crear cuentas de estación

Repetir el mismo proceso de dos pasos para cada estación de trabajo.

### Roles disponibles

| Rol | Estación | Acceso |
|---|---|---|
| `ADMIN` | Administrador | Acceso total a todas las APIs de staff |
| `CAJA` | Terminal de caja | `/caja`, `/api/payments`, `/api/orders` |
| `COCINA` | Pantallas de cocina (plancha, freidora, empaquetado) | `/cocina/*`, `/api/orders` (lectura y actualización de estado) |

### Ejemplo — crear cuenta de caja

1. En Supabase Dashboard → Authentication → Users → Invite user.
2. Email: `caja@cachuburger.com`, contraseña temporal.
3. Copiar UUID del usuario.
4. En SQL Editor:

```sql
INSERT INTO public.staff_roles (user_id, role)
VALUES ('<uuid-de-caja>', 'CAJA');
```

### Ejemplo — crear cuenta de estación de cocina

```sql
INSERT INTO public.staff_roles (user_id, role)
VALUES ('<uuid-plancha>', 'COCINA');
```

> **Nota:** En la implementación actual, todas las estaciones de cocina (plancha, freidora, empaquetado) usan el mismo rol `COCINA`. Si se necesita granularidad por estación en el futuro, se puede extender el enum `app_role` en la base de datos.

---

## 3. Desactivar un miembro del staff

Para revocar el acceso de un miembro sin eliminar su cuenta:

```sql
UPDATE public.staff_roles
SET is_active = false
WHERE user_id = '<uuid-del-miembro>';
```

**Efecto:** Inmediato. En la próxima solicitud a cualquier API protegida, `getStaffContext` consultará `staff_roles`, encontrará `is_active = false`, y retornará 403 Forbidden. No se requiere revocar el JWT ni esperar su expiración.

---

## 4. Reactivar un miembro del staff

```sql
UPDATE public.staff_roles
SET is_active = true
WHERE user_id = '<uuid-del-miembro>';
```

**Efecto:** Inmediato en la próxima solicitud.

---

## 5. Variables de entorno requeridas

### Variables de servidor (sin `NEXT_PUBLIC_`)

| Variable | Requerida | Descripción |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Si | Clave de servicio para validar JWTs y consultar `staff_roles` con bypass de RLS |
| `CRON_SECRET` | Si | Secret para autenticar llamadas al cron job (header `Authorization: Bearer`) |
| `KIOSK_DEVICE_TOKEN` | Si | Token para autenticar el dispositivo kiosco (nuevo en Corte 7A) |

### Variables públicas (con `NEXT_PUBLIC_`)

| Variable | Requerida | Descripción |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Si | URL del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Si | Clave anónima para el cliente de Supabase en el navegador |

### Variables eliminadas en Corte 7A

Las siguientes variables **ya no deben existir** en ningún entorno (Vercel, `.env.local`, CI):

```
NEXT_PUBLIC_KITCHEN_PIN_PLANCHA
NEXT_PUBLIC_KITCHEN_PIN_FREIDORA
NEXT_PUBLIC_KITCHEN_PIN_EMPAQUETADO
NEXT_PUBLIC_KITCHEN_PIN_CAJA
```

Si existen en Vercel, eliminarlas desde el dashboard: **Settings** → **Environment Variables** → borrar cada una.

> **Corte 7A no agrega ninguna variable `NEXT_PUBLIC_` nueva.** El nuevo `KIOSK_DEVICE_TOKEN` es exclusivamente de servidor.

---

## 6. Procedimiento de rollback

Si el nuevo sistema de autenticación causa problemas en producción, el rollback es revertir el despliegue en Vercel al commit anterior en `main` (antes del merge de `feature/v2-security-hardening`).

### Rollback en Vercel

1. Ir al Vercel Dashboard → proyecto → **Deployments**.
2. Encontrar el último despliegue estable de `main` (anterior al merge de Corte 7A).
3. Hacer clic en los tres puntos → **Promote to Production**.
4. Vercel restaura ese despliegue en segundos sin tiempo de inactividad.

### Rollback de base de datos

Si las migraciones ya fueron aplicadas en producción, el rollback de base de datos requiere ejecutar las siguientes queries en el SQL Editor de Supabase:

```sql
-- Revertir migración 20261130120000: eliminar políticas RLS
-- (ejecutar DROP POLICY para cada política creada en esa migración)
-- Ver el archivo supabase/migrations/20261130120000_rls_policies.sql para la lista

-- Revertir migración 20261130110000: eliminar RPC
DROP FUNCTION IF EXISTS public.process_staff_payment(uuid, numeric, text, uuid);

-- Revertir migración 20261130100000: eliminar tabla y columna
ALTER TABLE public.payments DROP COLUMN IF EXISTS paid_by;
DROP TABLE IF EXISTS public.staff_roles;
-- Nota: DROP VALUE en enums no está soportado en PostgreSQL < 14.
-- Si la versión de Supabase es >= 14, se puede hacer:
--   ALTER TYPE app_role DROP VALUE IF EXISTS 'CAJA';
-- Si no, dejar el enum con el valor extra no causa problemas de funcionamiento.
```

> **Importante:** El rollback de migraciones en PostgreSQL es manual y no atómico. Ejecutar con precaución. Siempre hacer un backup antes de modificar el schema de producción.

### Restaurar variables de entorno anteriores

Si se necesita restaurar el sistema de PINs anterior (no recomendado):

1. En Vercel Dashboard → Settings → Environment Variables.
2. Agregar de nuevo `NEXT_PUBLIC_KITCHEN_PIN_PLANCHA`, etc., con sus valores originales.
3. Hacer un nuevo despliegue para que los cambios tomen efecto.

---

## 7. Flujo de autenticación — Referencia técnica

```
[Staff Browser]
      |
      | POST /staff/login
      | { email, password }
      |
[Supabase Auth] ←──── supabase.auth.signInWithPassword()
      |
      | JWT (access_token)
      |
[useStaffSession hook]
      |
      | Bearer <token>
      |
[API Route: getStaffContext()]
      |
      |── supabase.auth.getUser(token) ──→ [Supabase Auth] → { user }
      |── supabase.from('staff_roles')      [Supabase DB]  → { role, is_active }
      |
      | Si is_active = false → 403 Forbidden
      | Si role no tiene permiso → 403 Forbidden
      | Si OK → { role, userId }
```

La función `ensureStaffRole(request, ['ADMIN', 'CAJA'])` en `src/lib/staff-auth.ts` encapsula este flujo y lanza `StaffAuthError` con el `statusCode` apropiado (401 si no hay token, 403 si el rol no está autorizado).
