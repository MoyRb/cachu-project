import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';

const DRIVER_ALLOWED_STATUSES = ['EN_REPARTO', 'ENTREGADO'] as const;

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['DRIVER', 'ADMIN']);

    const { id } = await params;
    const orderId = Number(id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return jsonError('Invalid order id');
    }

    const body = await request.json();
    const { status } = body;
    if (!DRIVER_ALLOWED_STATUSES.includes(status)) {
      return jsonError('Invalid status. Allowed: EN_REPARTO, ENTREGADO');
    }

    const supabase = getSupabaseAdmin();

    const { data: order, error: fetchError } = await supabase
      .from('orders')
      .select('id, type, status, driver_id')
      .eq('id', orderId)
      .single();

    if (fetchError || !order) {
      return jsonError('Not found', 404);
    }

    if (order.type !== 'DELIVERY') {
      return jsonError('Order is not a delivery order', 400);
    }

    // Ownership check: DRIVER can only update orders assigned to them
    if (auth.role === 'DRIVER' && order.driver_id !== auth.userId) {
      return jsonError('Forbidden', 403);
    }

    // EN_REPARTO requires a driver to be assigned
    if (status === 'EN_REPARTO' && !order.driver_id) {
      return jsonError('No driver assigned to this order', 400);
    }

    // Prevent backward transitions
    const ALLOWED_TRANSITIONS: Record<string, string[]> = {
      'LISTO_PARA_ENTREGAR': ['EN_REPARTO'],
      'EN_REPARTO': ['ENTREGADO'],
    };
    const allowed = ALLOWED_TRANSITIONS[order.status as string] ?? [];
    if (!allowed.includes(status)) {
      return jsonError(`Cannot transition from ${order.status} to ${status}`, 400);
    }

    const updateData: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
    };

    const { error: updateError } = await supabase
      .from('orders')
      .update(updateData)
      .eq('id', orderId);

    if (updateError) {
      throw new Error(updateError.message);
    }

    if (status === 'ENTREGADO') {
      // Clean up driver location — delivery complete
      await supabase.from('driver_locations').delete().eq('order_id', orderId);
    }

    const { data: updated, error: refetchError } = await supabase
      .from('orders')
      .select('id, order_number, status, driver_id')
      .eq('id', orderId)
      .single();

    if (refetchError) {
      throw new Error(refetchError.message);
    }

    return NextResponse.json({ order: updated });
  } catch (error) {
    if (error instanceof StaffAuthError) {
      return jsonError(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : 'Unauthorized';
    const status = message.startsWith('Server misconfigured') ? 500 : 401;
    return jsonError(message, status);
  }
}
