/*
 * CRON DESACTIVADO — Corte 7A
 *
 * El cron anterior eliminaba pedidos sin filtrar por estado,
 * destruyendo pedidos activos, pagados y en reparto (CRITICAL-4).
 *
 * Estrategia futura de archivado (NO destructiva):
 * - Crear tabla `orders_archive` con la misma estructura que `orders`.
 * - Mover (INSERT + DELETE) solo pedidos con status='ENTREGADO' y
 *   payment_status IN ('PAID','CANCELLED') con más de 30 días de antigüedad.
 * - Mantener un índice de búsqueda por order_number y customer_id.
 * - Nunca eliminar pedidos activos, en reparto, o con payment_status='AWAITING_PAYMENT'.
 * - El cron se reactiva únicamente cuando este mecanismo esté implementado y probado.
 */

import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json(
    { disabled: true, reason: 'Cron desactivado — Corte 7A. Ver comentario en route.ts para estrategia de archivado futura.' },
    { status: 410 },
  );
}
