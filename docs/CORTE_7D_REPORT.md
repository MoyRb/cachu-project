# Corte 7D — Documentación de Proyectos Vercel
**Fecha:** 2026-12-01
**Branch:** feature/v2-security-hardening

---

## Objetivo

Documentar la configuración de los 4 proyectos Vercel independientes que comparten el mismo
repositorio (`cachu-project`) y la misma instancia de Supabase, diferenciados únicamente por
la variable de entorno `APP_MODE` (y su contraparte `NEXT_PUBLIC_APP_MODE`).

---

## Archivos creados

| Archivo | Descripción |
|---|---|
| `docs/VERCEL_SETUP.md` | Guía completa de configuración de los 4 proyectos Vercel: env vars, rutas permitidas por modo, procedimiento de despliegue, migraciones requeridas y nota de atribución OSM |
| `docs/PROGRESS.md` | Tracker de cortes 6A–7F con estado, fecha y detalle de entregables por corte |

---

## Proyectos Vercel documentados

| Proyecto | APP_MODE | start_url |
|---|---|---|
| cachuburger-clientes | customer | /cliente |
| cachuburger-kiosco | kiosk | /kiosco |
| cachuburger-staff | staff | /caja |
| cachuburger-repartidor | driver | /driver/orders |

---

## Variables de entorno por proyecto

| Variable | clientes | kiosco | staff | repartidor |
|---|---|---|---|---|
| `NEXT_PUBLIC_APP_MODE` | customer | kiosk | staff | driver |
| `APP_MODE` | customer | kiosk | staff | driver |
| `NEXT_PUBLIC_SUPABASE_URL` | requerido | requerido | requerido | requerido |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | requerido | requerido | requerido | requerido |
| `SUPABASE_SERVICE_ROLE_KEY` | requerido | requerido | requerido | requerido |
| `KIOSK_DEVICE_TOKEN` | — | requerido | — | — |
| `CRON_SECRET` | — | — | requerido | — |

---

## Aislamiento de rutas

El middleware (`src/middleware.ts`) llama a `isAllowedForMode(pathname, appMode)` de
`src/lib/app-mode.ts` en cada request. Rutas fuera del allow-list reciben `404 Not Found`
antes de llegar a un page o API route handler.

| Modo | Rutas permitidas (resumen) |
|---|---|
| customer | `/`, `/cliente/*`, `/staff/login`, `/api/orders/*`, `/api/auth/*` |
| kiosk | `/`, `/kiosco/*`, `/api/orders/*`, `/api/kiosk/*` |
| staff | todo (allow-all; auth por handler) |
| driver | `/`, `/driver/*`, `/api/driver/*` |

---

## Manifests PWA

| Modo | name | short_name | display | theme_color |
|---|---|---|---|---|
| customer | CACHUBURGER | CACHUBURGER | standalone | #111111 |
| kiosk | CACHUBURGER Kiosco | Kiosco | fullscreen | #111111 |
| staff | CACHUBURGER Staff | Staff | standalone | #1a1a2e |
| driver | CACHUBURGER Driver | Driver | standalone | #0d4f3c |

---

## Notas

- Solo `cachuburger-staff` requiere `CRON_SECRET`; los demás proyectos no deben tenerlo.
- No se añade bloque `crons` en `vercel.json` a ningún proyecto (eliminado en Corte 7A por
  riesgo de ejecución simultánea en múltiples proyectos).
- `KIOSK_DEVICE_TOKEN` es un secreto server-side; nunca debe ir en una variable `NEXT_PUBLIC_*`.
- `SUPABASE_SERVICE_ROLE_KEY` bypasea todas las políticas RLS. Rotarlo antes del primer
  despliegue en producción si los proyectos legacy se consideran comprometidos.
- Cualquier mapa Leaflet/OSM en modo driver o customer debe mostrar la atribución
  `© OpenStreetMap contributors` visible en el mapa.
- No se realizaron cambios remotos en esta corte; toda la corte es documentación local.
