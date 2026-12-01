# CACHUBURGER — Plan de Despliegue V2
**Corte 6A — 2026-11-30 | Actualizado Corte 7C — 2026-12-01**

> Documento de planificación. No se realiza ningún cambio en Vercel todavía.
>
> **Estado Corte 7C:** middleware de aislamiento implementado, manifests por modo, rutas driver creadas.
> Las 4 secciones de rutas (§4) reflejan el estado actual implementado.

---

## 1. Estado actual

| Proyecto Vercel | Uso actual | Riesgo |
|---|---|---|
| `cachu-project` | Despliegue principal (todos los modos) | Tiene cron activo |
| `cachu-project-bzv2` | Despliegue secundario (propósito incierto) | Puede tener cron activo |
| `cachu-project-531p` | Despliegue terciario (propósito incierto) | Puede tener cron activo |

Todos los proyectos apuntan al mismo repositorio y presumiblemente a la misma
base de datos Supabase. Si los tres tienen `vercel.json` con el bloque `crons`,
el cleanup se ejecuta tres veces diariamente, con riesgo de condiciones de carrera.

---

## 2. Objetivo

Sustituir los tres proyectos actuales por cuatro proyectos bien definidos:

| Proyecto nuevo | Dominio objetivo | APP_MODE | Responsabilidad |
|---|---|---|---|
| `cachu-customer` | (conservar URL pública actual si es posible) | `customer` | App de clientes |
| `cachu-kiosk` | URL interna / dominio privado | `kiosk` | Terminal de pedidos |
| `cachu-staff` | URL interna / acceso restringido | `staff` | Cocina, caja, admin |
| `cachu-driver` | URL interna | `driver` | App de repartidores |

**El cron solo se ejecuta en un proyecto** — se propone `cachu-staff`, ya que
es el modo que contiene la operación del negocio.

---

## 3. Variables de entorno por proyecto

### Comunes a todos los proyectos

| Variable | Descripción |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave anon (pública) |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave service-role (secreta) |

### Por proyecto

| Variable | customer | kiosk | staff | driver |
|---|---|---|---|---|
| `APP_MODE` (servidor) | `customer` | `kiosk` | `staff` | `driver` |
| `NEXT_PUBLIC_APP_MODE` (UI) | `customer` | `kiosk` | `staff` | `driver` |
| `CRON_SECRET` | — | — | Requerido | — |
| `KIOSK_DEVICE_TOKEN` | — | Requerido | — | — |

> Nota: `APP_MODE` sin `NEXT_PUBLIC_` es la fuente de verdad del servidor.
> `NEXT_PUBLIC_APP_MODE` es solo para lógica de UI/middleware.

---

## 4. Restricciones de rutas por proyecto

Vercel no tiene restricción nativa de rutas por proyecto más allá de `vercel.json`.
La restricción real se implementa en el middleware y en las API routes.

### cachu-customer

**Rutas habilitadas:**
- `/` → redirect a `/cliente`
- `/cliente`, `/cliente/login`, `/cliente/registro`
- `/kiosco` (para hacer pedidos autenticados)
- `/api/customer/*`
- `POST /api/orders` (solo con Bearer token de cliente)
- `GET /api/products`

**Rutas bloqueadas (middleware devuelve 404 o redirect):**
- `/caja`, `/cocina/*`, `/ui-kit`
- `GET /api/orders`, `PATCH /api/orders/*`, `GET /api/orders/today`
- `POST /api/payments`

### cachu-kiosk

**Rutas habilitadas:**
- `/kiosco`
- `POST /api/orders` (solo DINEIN/TAKEOUT, sin Bearer token)
- `GET /api/products`
- `PATCH /api/orders/[id]/printed` (tipo `customer` únicamente)

**Rutas bloqueadas:**
- Todo lo demás

### cachu-staff

**Rutas habilitadas:**
- `/cocina/*`, `/caja`, `/ui-kit`
- Todos los `GET/PATCH /api/orders/*`
- `GET /api/orders/today`
- `POST /api/payments`
- `PATCH /api/order-items/*`

**Rutas bloqueadas:**
- `/cliente/*`
- `/api/customer/*` (excepto uso interno si es necesario)

**Cron:** solo este proyecto tiene el bloque `crons` en `vercel.json`.

### cachu-driver

**Rutas habilitadas:**
- `/driver/login` — login de repartidor (pública)
- `/driver/orders` — lista de pedidos a entregar (requiere sesión Supabase)
- `GET /api/driver/orders` — pedidos DELIVERY en LISTO_PARA_ENTREGAR / EN_REPARTO (requiere rol DRIVER o ADMIN)
- `PATCH /api/driver/orders/[id]/status` — actualizar a EN_REPARTO o ENTREGADO (requiere rol DRIVER o ADMIN)

**Rutas bloqueadas:**
- Todo lo demás

---

## 5. Manifests independientes

Cada proyecto necesita su propio `manifest.ts` o se puede parametrizar con `APP_MODE`:

```ts
// src/app/manifest.ts (propuesta para V2)
import type { MetadataRoute } from "next";

const configs: Record<string, MetadataRoute.Manifest> = {
  customer: {
    name: "Cachu Burger",
    short_name: "CachuBurger",
    start_url: "/cliente",
    display: "standalone",
    theme_color: "#111111",
    background_color: "#111111",
  },
  kiosk: {
    name: "Cachu Kiosco",
    short_name: "Kiosco",
    start_url: "/kiosco",
    display: "fullscreen",
    theme_color: "#111111",
    background_color: "#111111",
  },
  staff: {
    name: "Cachu Staff",
    short_name: "Staff",
    start_url: "/cocina",
    display: "standalone",
    theme_color: "#111111",
    background_color: "#111111",
  },
  driver: {
    name: "Cachu Repartidor",
    short_name: "Repartidor",
    start_url: "/driver",
    display: "standalone",
    theme_color: "#111111",
    background_color: "#111111",
  },
};

export default function manifest(): MetadataRoute.Manifest {
  const mode = process.env.APP_MODE ?? "customer";
  return { ...(configs[mode] ?? configs.customer), icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }] };
}
```

---

## 6. Service Workers y cookies de sesión

### Service Workers

Cada proyecto es una PWA independiente instalable. El service worker se registra
en `src/app/pwa-register.tsx`. Al tener orígenes distintos (dominios distintos),
los service workers no interfieren entre sí.

**Precaución:** si un usuario tenía instalada la PWA del proyecto antiguo
(`cachu-project`), el service worker antiguo puede servir contenido cacheado.
Se debe publicar un service worker vacío en el dominio antiguo para forzar
la desinstalación, o notificar a los usuarios.

### Cookies de sesión

Supabase Auth usa `localStorage` y cookies de sesión. Con dominios distintos:

- Las sesiones de cliente en `cachu-customer` no son visibles en `cachu-staff`.
- Esto es deseable: los clientes no tienen sesión de staff ni viceversa.
- Si el kiosco necesita recordar una sesión de dispositivo, puede usar
  `localStorage` con `KIOSK_DEVICE_TOKEN`.

---

## 7. Protección de despliegues actuales y revocación de accesos

**Antes de crear los nuevos proyectos:**

1. **Revocar `SUPABASE_SERVICE_ROLE_KEY`** en los proyectos comprometidos y
   generar una nueva clave en el panel de Supabase. Actualizar todos los
   proyectos activos con la nueva clave antes de revocar la antigua.

2. **Cambiar todos los PINs** de estaciones de cocina a valores no triviales.
   Retirar `NEXT_PUBLIC_KITCHEN_PIN_*` del bundle en la versión V2.

3. **Proteger los proyectos antiguos** contra acceso no autorizado:
   - Agregar Vercel Password Protection o IP allowlist a los proyectos
     `cachu-project-bzv2` y `cachu-project-531p` mientras están activos.
   - Desactivar el bloque `crons` en los proyectos secundarios para evitar
     ejecución múltiple del cleanup.

4. **No eliminar** los proyectos antiguos hasta que los nuevos estén validados
   en producción y el tráfico migrado.

---

## 8. Conservación del enlace público de clientes

El dominio principal de `cachu-project` (ej. `cachu-project.vercel.app`) es el
enlace que los clientes conocen. Para conservarlo:

1. Renombrar o reasignar el proyecto `cachu-project` a `cachu-customer`.
2. Configurar el dominio personalizado (si existe) apuntando al nuevo proyecto.
3. Agregar un redirect en los proyectos antiguos para rutas de cliente si es
   necesario durante la transición.

---

## 9. Responsable único del cron

**Regla:** solo el proyecto `cachu-staff` tiene el bloque `crons` en `vercel.json`.

Los demás proyectos tendrán un `vercel.json` sin `crons`:

```json
{}
```

O el campo completamente ausente.

Esto garantiza que el cleanup de pedidos se ejecuta exactamente una vez al día
a las 05:59 UTC, sin condiciones de carrera entre proyectos.

---

## 10. Pasos de migración ordenados

1. Corregir vulnerabilidades CRITICAL (Corte 7A) antes de crear proyectos nuevos.
2. Crear proyecto `cachu-staff` en Vercel, configurar variables de entorno,
   verificar que el cron solo corre en este proyecto.
3. Crear proyecto `cachu-customer` reasignando o clonando el proyecto principal.
4. Crear proyecto `cachu-kiosk`.
5. Crear proyecto `cachu-driver` cuando el modo driver esté implementado.
6. Validar cada proyecto en staging antes de apuntar dominios de producción.
7. Desactivar (no eliminar) los proyectos `cachu-project-bzv2` y
   `cachu-project-531p` una vez migrado el tráfico.
