import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['ADMIN', 'CAJA']);

    const { id } = await params;
    const orderId = Number(id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return jsonError('Invalid order id');
    }

    const body = await request.json();
    const { driver_id } = body as { driver_id: string | null };

    // Validate driver_id: must be a valid UUID string or null
    if (driver_id !== null && driver_id !== undefined) {
      if (typeof driver_id !== 'string' || !UUID_REGEX.test(driver_id)) {
        return jsonError('driver_id must be a valid UUID or null');
      }
    }

    const supabase = getSupabaseAdmin();

    // When assigning (non-null), verify the target user is an active DRIVER
    if (driver_id) {
      const { data: staffRecord, error: staffError } = await supabase
        .from('staff_roles')
        .select('role, is_active')
        .eq('user_id', driver_id)
        .single();

      if (staffError || !staffRecord || staffRecord.role !== 'DRIVER' || !staffRecord.is_active) {
        return jsonError('Target is not an active driver', 400);
      }
    }

    // Fetch the order
    const { data: order, error: fetchError } = await supabase
      .from('orders')
      .select('id, type, order_number, driver_id')
      .eq('id', orderId)
      .single();

    if (fetchError || !order) {
      return jsonError('Not found', 404);
    }

    // Only DELIVERY orders can be assigned a driver
    if (order.type !== 'DELIVERY') {
      return jsonError('Not a delivery order', 400);
    }

    // Update driver_id on the order
    const { error: updateError } = await supabase
      .from('orders')
      .update({ driver_id: driver_id ?? null, updated_at: new Date().toISOString() })
      .eq('id', orderId);

    if (updateError) {
      throw new Error(updateError.message);
    }

    // On driver_id change (including unassign to null), delete driver_locations
    const { error: delError } = await supabase.from('driver_locations').delete().eq('order_id', orderId);
    if (delError) {
      console.error('Failed to delete driver_locations on reassign:', delError.message);
    }

    // Refetch updated order
    const { data: updated, error: refetchError } = await supabase
      .from('orders')
      .select('id, order_number, driver_id')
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
    const message = error instanceof Error ? error.message : 'Internal error';
    const status = message.startsWith('Server misconfigured') ? 500 : 401;
    return jsonError(message, status);
  }
}
