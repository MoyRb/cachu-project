# CACHUBURGER — Release Checklist V2

**Branch:** `feature/v2-security-hardening`
**Fecha de preparación:** 2026-12-01 (Corte 7G)
**Estado:** PENDIENTE DE AUTORIZACIÓN FINAL

No ejecutar ningún paso hasta recibir autorización definitiva.

---

## 0. Pre-requisitos

- [ ] Acceso a la consola de Supabase del proyecto de producción
- [ ] Acceso al panel de Vercel de los proyectos existentes y permisos para crear nuevos
- [ ] `supabase` CLI instalado y proyecto linkeado (`npx supabase link --project-ref <id>`)
- [ ] Credenciales de respaldo generadas (ver sección 4)
- [ ] Ventana de mantenimiento acordada con el equipo (recomendado: fuera de horas pico)

---

## 1. Respaldo previo al deploy

```bash
# Respaldar la base de datos completa (formato custom de pg_dump)
pg_dump "$(supabase db url --linked)" \
  --format=custom \
  --file="backup_$(date +%Y%m%d_%H%M%S).dump"
```

Guardar el dump en almacenamiento externo (no en el repo). Verificar que el archivo no esté vacío antes de continuar.

---

## 2. Rotación de credenciales

Realizar antes del primer deploy V2 si los proyectos legacy se consideran comprometidos:

| Credencial | Acción | Dónde actualizar |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Rotar desde Supabase → Settings → API | Variables de todos los proyectos Vercel nuevos |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Rotar si se sospecha exposición | Variables de todos los proyectos Vercel nuevos |
| `KIOSK_DEVICE_TOKEN` | Generar nuevo secreto aleatorio (`openssl rand -hex 32`) | Solo proyecto `cachuburger-kiosco` |
| `CRON_SECRET` | Generar nuevo secreto aleatorio (`openssl rand -hex 32`) | Solo proyecto `cachuburger-staff` |

---

## 3. Crear primer usuario ADMIN

Después de aplicar las migraciones, crear el primer usuario ADMIN de producción:

```bash
# 1. Crear usuario en Supabase Auth (desde la consola o CLI)
#    Email: <admin-email>@cachu.mx
#    Password: segura, 16+ chars

# 2. Insertar role ADMIN (service_role requerido)
curl -X POST "https://<project-ref>.supabase.co/rest/v1/staff_roles" \
  -H "apikey: <service-role-key>" \
  -H "Authorization: Bearer <service-role-key>" \
  -H "Content-Type: application/json" \
  -d '{"user_id": "<admin-uuid>", "role": "ADMIN", "is_active": true}'
```

---

## 4. Crear cuenta de Juan como DRIVER

```bash
# 1. Crear usuario en Supabase Auth
#    Email: juan@cachu.mx (o el email acordado)
#    Password: temporal, compartir de forma segura (no por WhatsApp en texto plano)

# 2. Insertar role DRIVER
curl -X POST "https://<project-ref>.supabase.co/rest/v1/staff_roles" \
  -H "apikey: <service-role-key>" \
  -H "Authorization: Bearer <service-role-key>" \
  -H "Content-Type: application/json" \
  -d '{"user_id": "<juan-uuid>", "role": "DRIVER", "is_active": true}'

# 3. Comunicar acceso:
#    URL: https://cachuburger-repartidor.vercel.app/driver/login
#    Email: juan@cachu.mx
#    Password temporal: <contraseña>
#    Instrucción: cambiar contraseña desde el primer login
```

---

## 5. Merge y push

```bash
# Desde la máquina de desarrollo, después de recibir autorización definitiva:
git checkout main
git pull origin main
git merge feature/v2-security-hardening
# Verificar que el build local sigue en verde después del merge:
npm run build
# Si ok:
git push origin main
```

---

## 6. Aplicar migraciones a producción

```bash
# Verificar primero qué se va a aplicar:
npx supabase db push --linked --dry-run

# Migraciones esperadas (9):
# 20260122000000_add_order_items_notes_compat.sql   ← compat local, no-op en producción (IF NOT EXISTS)
# 20260122100000_create_order_with_items.sql         ← CREATE OR REPLACE, no-op si ya existe idéntica
# 20261130100000_add_staff_roles.sql
# 20261130110000_process_staff_payment.sql
# 20261130120000_rls_policies.sql
# 20270101000000_add_driver_role.sql
# 20270103000000_driver_locations.sql
# 20270104000000_upsert_driver_location_rpc.sql
# 20270105000000_atomic_location_cleanup_triggers.sql

# Aplicar (irreversible sin restore):
npx supabase db push --linked
```

Verificar que las 9 migraciones se aplicaron sin errores en la consola de Supabase → SQL Editor.

---

## 7. Crear 4 proyectos Vercel

Seguir `docs/VERCEL_SETUP.md` para cada proyecto. Orden recomendado:

| # | Proyecto | APP_MODE | URL sugerida |
|---|---|---|---|
| 1 | cachuburger-staff | staff | staff.cachuburger.mx |
| 2 | cachuburger-repartidor | driver | driver.cachuburger.mx |
| 3 | cachuburger-clientes | customer | cachuburger.mx |
| 4 | cachuburger-kiosco | kiosk | kiosco.cachuburger.mx |

Variables de entorno por proyecto: ver `docs/VERCEL_SETUP.md` sección Projects.

---

## 8. Verificación post-deploy por proyecto

### Staff
- [ ] `GET /caja` → redirect a `/staff/login` (sin sesión)
- [ ] Login con cuenta ADMIN → accede a `/caja`
- [ ] Crear pedido de prueba → aparece en lista
- [ ] `GET /driver/orders` → 404 (aislamiento de modo)

### Driver
- [ ] `GET /driver/orders` → redirect a `/driver/login` (sin sesión)
- [ ] Login con cuenta de Juan → accede a `/driver/orders`
- [ ] `GET /caja` → 404 (aislamiento de modo)

### Clientes
- [ ] `GET /cliente` → página de cliente
- [ ] `GET /caja` → 404 (aislamiento de modo)
- [ ] Registro de cliente nuevo → funciona
- [ ] Pedido a domicilio desde cliente → aparece en staff

### Kiosco
- [ ] `GET /kiosco` → página de kiosco
- [ ] `GET /driver/orders` → 404 (aislamiento de modo)
- [ ] Pedido DINEIN desde kiosco → aparece en staff

---

## 9. Verificación E2E del flujo GPS

Flujo completo a verificar manualmente (en staging o producción):

1. ADMIN/CAJA asigna pedido de tipo DELIVERY a Juan desde `/caja`
2. CAJA marca el pedido como pagado
3. Juan abre `/driver/orders` → ve el pedido con badge "Asignado a ti"
4. Juan toca "Iniciar reparto" → aparece diálogo de consentimiento GPS
5. Juan acepta → indicador "Compartiendo ubicación" aparece
6. Cliente abre `/cliente` → banner "Tu pedido está en camino" con link al mapa
7. Cliente abre `/cliente/seguimiento/[orderId]` → mapa Leaflet con marker del driver
8. El marker se mueve al moverse Juan (~8 s de latencia)
9. Juan toca "Entregar" → pedido pasa a ENTREGADO
10. Mapa del cliente muestra "Pedido entregado" y para el seguimiento

---

## 10. Retirar deployments legacy

Después de confirmar que los 4 proyectos nuevos están operativos:

- [ ] Desactivar (no eliminar) proyecto `cachu-project` en Vercel
- [ ] Desactivar `cachu-project-bzv2` en Vercel
- [ ] Desactivar `cachu-project-531p` en Vercel
- [ ] Esperar 7 días antes de eliminar (período de observación)

No eliminar los proyectos legacy hasta confirmar que no hay tráfico activo en ellos.

---

## 11. Procedimiento de recuperación (rollback)

**Escenario: bug crítico post-deploy**

```bash
# 1. En Vercel: re-deploy del commit anterior en cada proyecto afectado
#    (Vercel → proyecto → Deployments → Redeploy último deployment bueno)

# 2. Si la migración causó el problema:
#    NO intentar revertir la migración en producción (riesgo de pérdida de datos)
#    En su lugar: aplicar una migración correctiva
#    Restaurar desde backup solo como último recurso

# 3. Comunicar el rollback al equipo con:
#    - Commit del deployment bueno
#    - Síntoma del bug
#    - ETA de fix
```

**Escenario: versión legacy reactivada por error**

Las versiones legacy (`cachu-project`, `cachu-project-bzv2`, `cachu-project-531p`) usan
el sistema de auth antiguo (cabeceras `x-role`/`x-user-id`). Si se reactivan:

- Los pagos quedan sin autenticación real (VULNERABILIDAD CRITICAL — Corte 6A hallazgo #2)
- El cron puede eliminar pedidos activos (VULNERABILIDAD CRITICAL — Corte 6A hallazgo #4)
- El webhook de pagos no valida firma HMAC

**NO reactivar versiones legacy sin aplicar las migraciones V2 y sin revisar el código.**

---

## 12. Capturas de pantalla de producción

A completar manualmente después del deploy. Ver procedimiento en sección 9.

| Pantalla | Descripción | Formato |
|---|---|---|
| `/caja` con columna Repartidor | Vista de caja con pedido DELIVERY asignado | Desktop |
| `/driver/orders` GPS activo | Panel del repartidor compartiendo ubicación | Móvil (Chrome DevTools) |
| `/driver/history` | Historial de entregas completadas | Móvil |
| `/cliente/seguimiento/[id]` | Mapa Leaflet con marker del driver | Móvil |
| `/cliente` con banner activo | Banner "Tu pedido está en camino" | Móvil |

---

## Migraciones pendientes (resumen)

| Archivo | Corte | Descripción | Seguridad |
|---|---|---|---|
| `20260122000000_add_order_items_notes_compat.sql` | pre-V2 | `ALTER TABLE order_items ADD COLUMN IF NOT EXISTS notes text` | Idempotente — no-op si columna ya existe |
| `20260122100000_create_order_with_items.sql` | pre-V2 | `CREATE OR REPLACE FUNCTION create_order_with_items(...)` — firma y body idénticos a producción; solo `service_role` tiene EXECUTE | Idempotente — no-op si función ya existe con misma firma; no cambia permisos |
| `20261130100000_add_staff_roles.sql` | 7A | Enum `app_role`, tabla `staff_roles` | — |
| `20261130110000_process_staff_payment.sql` | 7A | RPC `process_staff_payment` (atómica) | — |
| `20261130120000_rls_policies.sql` | 7B | RLS en 7 tablas | — |
| `20270101000000_add_driver_role.sql` | 7C | Valor `DRIVER` en enum, `driver_id` en orders | — |
| `20270103000000_driver_locations.sql` | 7F | Tabla `driver_locations`, RLS, Realtime | — |
| `20270104000000_upsert_driver_location_rpc.sql` | 7G | RPC `upsert_driver_location` (atómica) | — |
| `20270105000000_atomic_location_cleanup_triggers.sql` | 7G R1 | Triggers AFTER UPDATE para borrado atómico de `driver_locations` (privacidad) | — |

**Nota sobre las dos migraciones pre-V2:** estaban en el repo pero no rastreadas en producción. El dry-run las detecta. Ambas son idempotentes: `IF NOT EXISTS` y `CREATE OR REPLACE` garantizan que no alteran datos ni permisos si la función/columna ya existe en producción.
