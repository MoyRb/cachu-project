# CACHUBURGER — Progreso por Cortes

## Corte 6A — Auditoría (completado)
- 17 hallazgos documentados en SECURITY_AUDIT.md
- 4 documentos de arquitectura y planeación creados

## Corte 7A — Hardening (en progreso / completado localmente)
- [x] Cron destructivo desactivado
- [x] Webhook sin firma desactivado
- [x] Auth de staff: cabeceras → JWT verificado en servidor
- [x] /api/payments: protegido + validación de monto
- [x] staff_roles + process_staff_payment migrations (local)
- [x] RLS migrations (local)
- [x] Vitest suite
- [x] Playwright E2E suite
- [ ] Migraciones aplicadas en producción (pendiente autorización)
- [ ] Primera cuenta admin creada (pendiente)
- [ ] Despliegues separados en Vercel (Corte 8A)
