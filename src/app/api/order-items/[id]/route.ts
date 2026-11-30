import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError, StaffRole } from '@/lib/staff-auth';

const ITEM_STATUSES = ['EN_COLA', 'PENDIENTE', 'EN_PREPARACION', 'LISTO'] as const;
const ORDER_READY_STATUSES = ['RECIBIDO', 'EN_PROCESO'] as const;
const KITCHEN_ROLES: StaffRole[] = ['ADMIN', 'PLANCHA', 'FREIDORA'];

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, KITCHEN_ROLES);

    const { id } = await params;
    const itemId = Number(id);
    if (!Number.isFinite(itemId) || itemId <= 0) {
      return jsonError(`Invalid item id: ${id}`);
    }

    let supabase;
    try {
      supabase = getSupabaseAdmin();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Server misconfigured';
      if (process.env.NODE_ENV !== 'production') {
        console.error('[order-items] supabase config error:', message);
      }
      return jsonError(message, 500);
    }

    let body: Record<string, unknown> = {};
    try {
      const rawBody = await request.text();
      if (rawBody) {
        body = JSON.parse(rawBody);
      }
    } catch (error) {
      return jsonError('Invalid JSON');
    }

    const desiredRaw = body.status ?? body.nextStatus ?? body.next_status;
    if (typeof desiredRaw !== 'string') {
      return jsonError('Missing status');
    }
    const desired = desiredRaw.trim();
    if (!desired) {
      return jsonError('Missing status');
    }

    if (process.env.NODE_ENV === 'development') {
      console.debug('[order-items] PATCH', {
        paramsId: id,
        itemId,
        desired,
        role: auth.role,
        userId: auth.userId,
      });
    }
    if (!ITEM_STATUSES.includes(desired as (typeof ITEM_STATUSES)[number])) {
      return jsonError('Invalid status');
    }

    const { data: item, error: itemError } = await supabase
      .from('order_items')
      .select('id, station, order_id, product_id')
      .eq('id', itemId)
      .maybeSingle();
    if (itemError) {
      return jsonError(`Supabase error: ${itemError.message}`, 500);
    }
    if (!item) {
      return jsonError('Order item not found', 404);
    }

    if (
      (auth.role === 'PLANCHA' && item.station !== 'PLANCHA') ||
      (auth.role === 'FREIDORA' && item.station !== 'FREIDORA')
    ) {
      return jsonError('Forbidden', 403);
    }

    const { data: updated, error: updateError } = await supabase
      .from('order_items')
      .update({ status: desired, updated_at: new Date().toISOString() })
      .eq('id', itemId)
      .select('*')
      .maybeSingle();
    if (updateError) {
      return jsonError(`Supabase error: ${updateError.message}`, 500);
    }
    if (!updated) {
      return jsonError('Order item not found', 404);
    }

    if (desired === 'LISTO') {
      const { count, error: remainingError } = await supabase
        .from('order_items')
        .select('id', { count: 'exact', head: true })
        .eq('order_id', item.order_id)
        .neq('status', 'LISTO');
      if (remainingError) {
        throw new Error(remainingError.message);
      }

      if (count === 0) {
        const { data: order, error: orderError } = await supabase
          .from('orders')
          .select('id, status')
          .eq('id', item.order_id)
          .single();
        if (orderError || !order) {
          throw new Error(orderError?.message ?? 'Order not found');
        }

        if (ORDER_READY_STATUSES.includes(order.status)) {
          const { error: orderUpdateError } = await supabase
            .from('orders')
            .update({ status: 'LISTO_PARA_EMPACAR', updated_at: new Date().toISOString() })
            .eq('id', item.order_id);
          if (orderUpdateError) {
            throw new Error(orderUpdateError.message);
          }
        }
      }
    }

    return NextResponse.json({ item: updated });
  } catch (error) {
    if (error instanceof StaffAuthError) {
      if (process.env.NODE_ENV !== 'production') {
        console.error('[order-items] auth error:', error.message);
      }
      return jsonError(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : 'Unauthorized';
    if (process.env.NODE_ENV !== 'production') {
      console.error('[order-items] error:', message);
    }

    if (message === 'Forbidden') {
      return jsonError(message, 403);
    }
    if (message.startsWith('Server misconfigured')) {
      return jsonError(message, 500);
    }

    return jsonError(message, 401);
  }
}
