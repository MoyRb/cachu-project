# CACHUBURGER — Auditoría de Seguridad
**Corte 6A — 2026-11-30**

> Estado: solo lectura. No se modificó ningún archivo funcional.

---

## Resumen ejecutivo

El sistema tiene cuatro vulnerabilidades **CRITICAL** que permiten a cualquier usuario
anónimo en internet comprometer la integridad financiera y operativa del negocio:
el endpoint de pagos no tiene autenticación alguna, el endpoint de webhook tampoco,
y toda la autenticación del staff se basa en cabeceras HTTP que el navegador puede
falsificar libremente. Adicionalmente el cron puede eliminar pedidos activos y
pagados. Estos cuatro problemas deben mitigarse antes de cualquier desarrollo nuevo.

---

## 1. Estado real del repositorio

| Componente | Estado |
|---|---|
| `npm run build` | PASS (sin errores TypeScript ni de compilación) |
| `npm run lint` | 1 error (`setState` en efecto en `useKitchenRole.ts:23`), 1 warning |
| `git diff --stat` | Limpio — no hay cambios pendientes |
| Rama activa | `main` |

### Variables de entorno requeridas

| Variable | Alcance | Descripción |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Público (browser) | URL del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Público (browser) | Clave anon para el cliente JS |
| `SUPABASE_SERVICE_ROLE_KEY` | Servidor únicamente | Clave service-role; bypasea RLS |
| `NEXT_PUBLIC_APP_MODE` | Público (browser) | Modo de la app: `customer`, `staff`, etc. |
| `CRON_SECRET` | Servidor | Secreto para autorizar el cron manualmente |
| `NEXT_PUBLIC_KITCHEN_PIN_PLANCHA` | Público (bundle) | PIN de la estación plancha (ver hallazgo #5) |
| `NEXT_PUBLIC_KITCHEN_PIN_FREIDORA` | Público (bundle) | PIN de la estación freidora (ver hallazgo #5) |
| `NEXT_PUBLIC_KITCHEN_PIN_EMPAQUETADO` | Público (bundle) | PIN de la estación empaquetado (ver hallazgo #5) |

---

## 2. Vulnerabilidades detectadas

### CRITICAL-1: Autenticación de staff basada en cabeceras HTTP falsificables

**Archivo:** `src/lib/auth.ts:12-43`

```ts
export function getAuthContext(request: NextRequest): AuthContext {
  const rawRoleHeader = request.headers.get('x-role');   // cualquier cliente puede poner esto
  const rawUserIdHeader = request.headers.get('x-user-id');
  ...
  return { role: roleHeader as Role, userId };
}
```

`getAuthContext` lee `x-role` y `x-user-id` directamente de los encabezados HTTP sin
ninguna firma criptográfica ni validación contra una sesión real. Cualquier cliente
anónimo puede enviar:

```
curl -H "x-role: ADMIN" -H "x-user-id: 1" https://cachu.vercel.app/api/orders
```

y obtener acceso completo a todos los pedidos, cambiar estados, consultar el resumen
financiero del día, y más.

**Endpoints afectados (todos protegidos solo con este mecanismo):**

| Endpoint | Método | Acceso requerido |
|---|---|---|
| `/api/orders` | GET | ADMIN, PLANCHA, FREIDORA, EMPAQUETADO |
| `/api/orders` | POST | Permite crear DELIVERY solo con ADMIN |
| `/api/orders/[id]` | GET | ADMIN, PLANCHA, FREIDORA, EMPAQUETADO |
| `/api/orders/[id]` | PATCH | ADMIN, EMPAQUETADO |
| `/api/orders/[id]/ticket` | GET | ADMIN, PLANCHA, FREIDORA, EMPAQUETADO |
| `/api/orders/[id]/printed` | PATCH | ADMIN, EMPAQUETADO |
| `/api/order-items/[id]` | PATCH | ADMIN, PLANCHA, FREIDORA |
| `/api/orders/today` | GET | ADMIN únicamente |

**Impacto:** acceso total a datos operativos, posibilidad de alterar estados de
pedidos, leer resúmenes financieros, marcar tickets como impresos.

**Medida inmediata:** mover la validación de identidad del staff a Supabase Auth
(JWT verificado en servidor). Ver ARCHITECTURE_V2.md §3.

---

### CRITICAL-2: `/api/payments` no tiene autenticación

**Archivo:** `src/app/api/payments/route.ts:9-71`

```ts
export async function POST(request: NextRequest) {
  // Sin getAuthContext, sin verificación de Bearer token, sin nada
  const payload = await request.json();
  const orderId = payload?.order_id;
  ...
  await supabase.from('payments').insert({ order_id: orderId, amount_cents, ... });
  await supabase.from('orders').update({ payment_status: 'PAID', paid_at: ... }).eq('id', orderId);
  await supabase.rpc('finalize_customer_purchase', { p_order_id: numericOrderId });
}
```

Cualquier usuario anónimo puede marcar cualquier pedido como PAID, establecer el
monto que desee (incluyendo $0.01), y disparar la acreditación de puntos de lealtad.

**Impacto:** fraude financiero directo, corrupción del programa de puntos.

**Medida inmediata:** requerir autenticación de staff (cabecera con JWT verificado)
antes de insertar en `payments`. El cliente (kiosco, delivery) NUNCA debe poder
registrar un pago directamente.

---

### CRITICAL-3: `/api/payments/webhook` sin autenticación ni verificación de firma

**Archivo:** `src/app/api/payments/webhook/route.ts:4-32`

```ts
export async function POST(request: NextRequest) {
  const payload = await request.json().catch(() => null);
  // Si llega un payload con order_id y amount_cents válidos, se inserta
  if (payload && Number.isInteger(orderId) && Number.isInteger(amountCents)) {
    await supabase.from('payments').insert({ ... raw_json: payload });
  }
  return NextResponse.json({ received: true });
}
```

Este endpoint:
- No verifica firma HMAC del proveedor de pago.
- No tiene secreto compartido.
- Acepta cualquier JSON con `order_id` y `amount_cents`.
- El campo `status` se acepta del body directamente.
- Llega a la tabla `payments` con service role, sin RLS.

**Impacto:** un atacante puede inyectar registros de pago falsos para cualquier
pedido, con cualquier estado y monto.

**Medida inmediata:** agregar verificación de firma HMAC antes de procesar el
payload, o desactivar el endpoint hasta que se integre un proveedor real.

---

### CRITICAL-4: El cron elimina pedidos activos y pagados

**Archivo:** `src/app/api/cron/cleanup-orders/route.ts:38-56`

```ts
const cutoffIso = new Date(Date.now() - ONE_HOUR_MS).toISOString();

const { data: oldOrders } = await supabase
  .from("orders")
  .select("id")
  .lt("created_at", cutoffIso);  // SIN filtro de status ni payment_status
```

El cron elimina TODOS los pedidos creados hace más de 1 hora, independientemente
de su estado. Un pedido PAID + EN_REPARTO creado a las 12:00 será eliminado a
las 13:01. Esto destruye:

- El registro operativo del pedido.
- Los items relacionados (cascade).
- El pago registrado (cascade).
- La posibilidad de vincular historial de cliente (aunque `customer_order_history`
  sobrevive al no tener FK hacia `orders`).

**Impacto:** pérdida de datos operativos, imposibilidad de auditar pedidos del día,
clientes sin rastro de su pedido activo.

**Medida inmediata:** agregar filtro `.in('status', ['ENTREGADO'])` o
`.eq('payment_status', 'AWAITING_PAYMENT')` para proteger pedidos activos/pagados.

---

### HIGH-1: PINs de cocina expuestos en el bundle del navegador

**Archivo:** `src/app/cocina/page.tsx:34-45`

```ts
const PLANCHA_PIN = resolvePin(process.env.NEXT_PUBLIC_KITCHEN_PIN_PLANCHA, "1111");
const FREIDORA_PIN = resolvePin(process.env.NEXT_PUBLIC_KITCHEN_PIN_FREIDORA, "2222");
const EMPAQUETADO_PIN = resolvePin(process.env.NEXT_PUBLIC_KITCHEN_PIN_EMPAQUETADO, "3333");
```

Las variables `NEXT_PUBLIC_*` se incrustan en el bundle de JavaScript en tiempo de
compilación y son visibles para cualquier persona que inspeccione el JS de la
página. Los valores por defecto (1111, 2222, 3333) son trivialmente adivinables.

Aunque el PIN solo guarda el rol en `localStorage`, dicho localStorage controla
qué cabeceras `x-role`/`x-user-id` se envían al servidor — el problema raíz es
CRITICAL-1. El PIN es el único mecanismo de control de acceso local y es visible.

**Impacto:** cualquier empleado o visitante con DevTools puede conocer el PIN de
cualquier estación.

---

### HIGH-2: IDs de usuario de staff son enteros fijos y predecibles

**Archivo:** `src/app/cocina/page.tsx:50-70`

```ts
const ROLE_OPTIONS: RoleOption[] = [
  { role: "PLANCHA",     userId: 2, ... },
  { role: "FREIDORA",    userId: 3, ... },
  { role: "EMPAQUETADO", userId: 4, ... },
];
```

**Archivo:** `src/hooks/useCajaSession.ts:20-21`

```ts
const getUserIdSnapshot = () => getStoredKitchenUserId() ?? 1;  // 1 = ADMIN hardcodeado
```

Los user IDs del staff no son identidades reales; son enteros fijos hardcodeados
en el frontend. `userId=1` siempre es ADMIN. No existe ninguna tabla que vincule
estos IDs a credenciales reales.

**Impacto:** cuando se corrija CRITICAL-1, el modelo de identidad del staff deberá
reemplazarse completamente. No existe una fuente de verdad real para "quién está
autenticado como ADMIN".

---

### HIGH-3: `delivery_fee_cents` lo fija el cliente en modo kiosco

**Archivo:** `src/app/api/orders/route.ts:359-370`

```ts
const deliveryFeeApplies = type === 'DELIVERY' || type === 'TAKEOUT';
const deliveryFee = deliveryFeeApplies
  ? Number.isInteger(delivery_fee_cents) ? Number(delivery_fee_cents) : 0
  : 0;
```

En modo kiosco y staff, el `delivery_fee_cents` se acepta directamente del body
de la solicitud sin validarlo contra un valor autorizado por el servidor. Un
cliente de kiosco podría enviar `"delivery_fee_cents": -500` para reducir el total.

Nota: el modo CUSTOMER sí sobreescribe precios desde la base de datos, pero no
overridea el `delivery_fee`.

**Impacto:** manipulación del total del pedido en modos kiosco y staff.

---

### HIGH-4: `create_order_with_items` RPC firma en BD vs. expectativa del código

**Archivo:** `supabase/migrations/init_schema.sql:139-215`
**Archivo:** `src/app/api/orders/route.ts:420-421`

La migración define:
```sql
CREATE OR REPLACE FUNCTION public.create_order_with_items(...) RETURNS bigint
```

Pero el código de la API espera:
```ts
const rpcRow = Array.isArray(data) ? data[0] : data;
const orderId = rpcRow?.order_id;    // propiedad de objeto
const orderNumber = rpcRow?.order_number;
```

Si la función en la BD real retorna solo un `bigint`, `rpcRow?.order_id` es
`undefined` y el pedido falla silenciosamente o arroja error 500 en producción.
Se infiere que la función fue actualizada manualmente en la BD sin reflejarse en
las migraciones del repositorio.

**Impacto:** desincronización repositorio-BD, imposible reproducir el entorno en
staging sin conocer la versión real del RPC.

---

### MEDIUM-1: No existen políticas RLS en ninguna tabla

Las migraciones en `supabase/migrations/` no definen `ENABLE ROW LEVEL SECURITY`
ni `CREATE POLICY` para ninguna tabla. Todas las tablas son accesibles sin
restricción con la clave anon key si alguien llama directamente a la API de
Supabase, sin pasar por las API routes de Next.js.

**Tablas sin RLS confirmado:**
`orders`, `order_items`, `payments`, `loyalty_accounts`, `loyalty_ledger`,
`customer_order_history`, `products`, `categories`, `users`

**Impacto:** un usuario con la `ANON_KEY` (que es pública en el bundle del browser)
puede consultar todas las tablas directamente desde un cliente PostgREST sin pasar
por ninguna API route.

---

### MEDIUM-2: Realtime expone todos los pedidos a cualquier suscriptor

**Archivo:** `src/app/caja/page.tsx:404-429`

```ts
const channel = supabaseBrowser.channel("caja-orders");
channel.on("postgres_changes",
  { event: "INSERT", schema: "public", table: "orders" },
  (payload) => { ... }
);
```

El canal `caja-orders` escucha todos los INSERTs de la tabla `orders` sin
filtro. Como no hay RLS en `orders`, cualquier cliente con la `ANON_KEY` puede
suscribirse al mismo canal y recibir datos de todos los pedidos nuevos en tiempo
real (nombre del cliente, teléfono, dirección, total).

**Impacto:** fuga de datos de clientes en tiempo real a cualquier suscriptor
anónimo.

---

### MEDIUM-3: El monto de pago no se valida contra el total del pedido

**Archivo:** `src/app/api/payments/route.ts:22-23`

```ts
if (!Number.isInteger(amountCents) || amountCents <= 0) {
  return jsonError('amount_cents must be a positive integer');
}
```

No existe ninguna consulta que verifique que `amountCents` coincide con
`order.total_cents`. Se puede registrar un pago de $1 MXN para un pedido de $200.

**Impacto:** cuando se agregue autenticación a `/api/payments`, el cajero o un
atacante podría pagar montos incorrectos.

---

### MEDIUM-4: `CRON_SECRET` acepta comparación de texto plano via URL

**Archivo:** `src/app/api/cron/cleanup-orders/route.ts:14-21`

```ts
const querySecret = request.nextUrl.searchParams.get("secret")?.trim() ?? "";
return querySecret === configuredSecret;
```

El secreto viaja en la URL como query param (`?secret=xxx`), que aparece en logs
de servidor, historial del navegador y encabezados Referer. Debe usar un header
de autorización en su lugar.

Adicionalmente, la verificación del user-agent `vercel-cron/1.0` (líneas 7-11)
es trivialmente falsificable por cualquier cliente HTTP.

---

### MEDIUM-5: Tres proyectos Vercel pueden ejecutar el cron simultáneamente

Los tres proyectos existentes (`cachu-project`, `cachu-project-bzv2`,
`cachu-project-531p`) comparten el mismo repositorio. Si todos tienen la misma
`vercel.json` con el cron configurado, Vercel disparará el cron desde los tres
proyectos a la misma hora, resultando en:

- Tres ejecuciones concurrentes del cleanup.
- Posibles condiciones de carrera al eliminar los mismos pedidos.
- El `SUPABASE_SERVICE_ROLE_KEY` debe estar disponible en los tres proyectos.

---

### LOW-1: Cron autorizable por user-agent falsificable

**Archivo:** `src/app/api/cron/cleanup-orders/route.ts:7-12`

```ts
const isVercelCron = userAgent.includes("vercel-cron/1.0");
if (isVercelCron) return true;
```

Cualquier cliente puede enviar `User-Agent: vercel-cron/1.0` para ejecutar el
cron sin el `CRON_SECRET`. Combinado con CRITICAL-4, esto permite a un atacante
eliminar pedidos activos en cualquier momento.

---

### LOW-2: Middleware no protege rutas de staff en modo customer

**Archivo:** `src/middleware.ts:9-23`

```ts
if (appMode !== "customer") {
  return NextResponse.next();  // sin protección para otros modos
}
if (!isStaffPath(request.nextUrl.pathname)) {
  return NextResponse.next();
}
// Solo redirige /caja, /cocina, /ui-kit cuando appMode === "customer"
```

- En modo `customer`, el middleware redirige `/caja` y `/cocina` a `/kiosco`.
  Pero un cliente podría acceder a `/kiosco`, que tiene toda la lógica de pedidos.
- Las rutas `/api/*` no están en el matcher, por lo que nunca son interceptadas
  por el middleware.
- En modo distinto de `customer`, no hay ninguna protección de rutas.

---

### LOW-3: `payment_status` enum en BD difiere del usado en el código

**Archivo:** `supabase/migrations/init_schema.sql:28-29`

```sql
CREATE TYPE payment_status AS ENUM ('PENDIENTE','APROBADO','RECHAZADO','CANCELADO');
```

**Archivo:** `src/lib/kitchen/types.ts:27`

```ts
export type PaymentStatus = "AWAITING_PAYMENT" | "PAID" | "CANCELLED";
```

**Archivo:** `src/app/api/orders/route.ts:16`

```ts
const PAYMENT_STATUSES = ['AWAITING_PAYMENT', 'PAID', 'CANCELLED'] as const;
```

El enum de la BD usa `PENDIENTE/APROBADO/RECHAZADO/CANCELADO` pero el código usa
`AWAITING_PAYMENT/PAID/CANCELLED`. Uno de los dos está desincronizado con la BD
real. Las queries con `.eq('payment_status', 'PAID')` pueden no funcionar si el
enum en la BD tiene `APROBADO`.

---

### LOW-4: Dos archivos de migración con contenido idéntico

`supabase/migrations/init_schema.sql` y
`supabase/migrations/20260121231036_init_schema.sql`

Ambos definen el mismo schema inicial. Si se ejecutan ambos, los `IF NOT EXISTS`
previenen duplicados, pero la función `create_order_with_items` se sobreescribiría
con la versión más antigua. Supabase CLI solo ejecuta archivos con timestamp (el
segundo); el primero parece ser un remanente manual.

---

## 3. Tabla de clasificación consolidada

| ID | Severidad | Descripción | Archivo principal | Líneas |
|---|---|---|---|---|
| CRITICAL-1 | CRITICAL | Cabeceras x-role/x-user-id falsificables | `src/lib/auth.ts` | 12-43 |
| CRITICAL-2 | CRITICAL | `/api/payments` sin autenticación | `src/app/api/payments/route.ts` | 9-71 |
| CRITICAL-3 | CRITICAL | Webhook sin firma HMAC | `src/app/api/payments/webhook/route.ts` | 4-32 |
| CRITICAL-4 | CRITICAL | Cron elimina pedidos activos/pagados | `src/app/api/cron/cleanup-orders/route.ts` | 38-56 |
| HIGH-1 | HIGH | PINs de cocina en bundle público | `src/app/cocina/page.tsx` | 34-45 |
| HIGH-2 | HIGH | User IDs de staff hardcodeados | `src/app/cocina/page.tsx`, `src/hooks/useCajaSession.ts` | 50-70, 20 |
| HIGH-3 | HIGH | delivery_fee_cents no validado servidor | `src/app/api/orders/route.ts` | 359-370 |
| HIGH-4 | HIGH | RPC firma desincronizada con BD | `supabase/migrations/init_schema.sql` | 139-215 |
| MEDIUM-1 | MEDIUM | Sin políticas RLS en ninguna tabla | `supabase/migrations/*.sql` | — |
| MEDIUM-2 | MEDIUM | Realtime expone todos los pedidos | `src/app/caja/page.tsx` | 404-429 |
| MEDIUM-3 | MEDIUM | Monto de pago sin validar vs total | `src/app/api/payments/route.ts` | 22-23 |
| MEDIUM-4 | MEDIUM | CRON_SECRET en URL query param | `src/app/api/cron/cleanup-orders/route.ts` | 14-21 |
| MEDIUM-5 | MEDIUM | Cron en múltiples proyectos Vercel | `vercel.json` | — |
| LOW-1 | LOW | User-agent falsificable para cron | `src/app/api/cron/cleanup-orders/route.ts` | 7-12 |
| LOW-2 | LOW | Middleware no cubre rutas API | `src/middleware.ts` | 9-23 |
| LOW-3 | LOW | Enum payment_status desincronizado | `supabase/migrations/init_schema.sql`, `src/lib/kitchen/types.ts` | 28-29, 27 |
| LOW-4 | LOW | Archivo de migración duplicado | `supabase/migrations/init_schema.sql` | — |

---

## 4. Medidas inmediatas de contención

Acciones de bajo riesgo que pueden tomarse ahora sin modificar el flujo funcional:

1. **Agregar filtro al cron** (CRITICAL-4): filtrar por `status NOT IN ('ENTREGADO')` o agregar condición `payment_status = 'AWAITING_PAYMENT'` para no eliminar pedidos pagados.

2. **Requerir autenticación en `/api/payments`** (CRITICAL-2): agregar verificación de Bearer token de Supabase Auth OR cabecera de staff válida. Bloquear si ninguna de las dos está presente.

3. **Desactivar el webhook** (CRITICAL-3): comentar o devolver 404 en `payments/webhook/route.ts` hasta que haya un proveedor de pago real con firma verificable.

4. **Configurar el cron solo en un proyecto Vercel** (MEDIUM-5): remover `vercel.json` o el bloque `crons` de los proyectos secundarios hasta que se resuelva la separación de despliegues.

5. **Mover PINs a variables de servidor** (HIGH-1): renombrar a `KITCHEN_PIN_PLANCHA` (sin `NEXT_PUBLIC_`) y leerlos solo en un API route de autenticación, nunca en el bundle del cliente.

6. **Verificar enum en Supabase** (LOW-3): ejecutar `SELECT enum_range(NULL::payment_status)` en la BD para confirmar los valores reales y actualizar el código o la BD según corresponda.

---

## 5. Resultado de herramientas

### npm run build
```
✓ Compiled successfully in 4.9s
✓ Generating static pages (25/25)
Sin errores de TypeScript
```

### npm run lint
```
src/app/api/order-items/[id]/route.ts
  59:14  warning  'error' is defined but never used  @typescript-eslint/no-unused-vars

src/hooks/useKitchenRole.ts
  23:7  error  Avoid calling setState() directly within an effect  react-hooks/set-state-in-effect

1 error, 1 warning
```

### git diff --stat
```
(limpio — no hay cambios pendientes)
```
