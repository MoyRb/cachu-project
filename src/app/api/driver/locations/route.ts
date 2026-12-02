import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['DRIVER', 'ADMIN']);

    const body = await request.json();
    const { order_id, lat, lng } = body;

    // Validate order_id
    if (order_id === undefined || order_id === null || !Number.isInteger(order_id) || order_id <= 0) {
      return jsonError('order_id must be a positive integer', 422);
    }

    // Validate lat
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      return jsonError('lat must be a finite number between -90 and 90', 422);
    }

    // Validate lng
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      return jsonError('lng must be a finite number between -180 and 180', 422);
    }

    const supabase = getSupabaseAdmin();

    // Fetch order
    const { data: order, error: fetchError } = await supabase
      .from('orders')
      .select('id, type, status, driver_id')
      .eq('id', order_id)
      .single();

    if (fetchError || !order) {
      return jsonError('Not found', 404);
    }

    // Check order is in EN_REPARTO
    if (order.status !== 'EN_REPARTO') {
      return jsonError('Order not in EN_REPARTO', 409);
    }

    // Check driver ownership (both DRIVER and ADMIN must be the assigned driver)
    if (order.driver_id !== auth.userId) {
      return jsonError('Forbidden', 403);
    }

    // Atomic rate-limit check + upsert via RPC (uses FOR UPDATE to serialize concurrent callers)
    const { data: rpcResult, error: rpcError } = await supabase.rpc('upsert_driver_location', {
      p_driver_id: auth.userId,
      p_order_id: order_id,
      p_lat: lat,
      p_lng: lng,
    });

    if (rpcError) {
      throw new Error(rpcError.message);
    }

    if (rpcResult && (rpcResult as { ok: boolean; reason?: string }).ok === false) {
      return jsonError('Too soon', 409);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof StaffAuthError) {
      return jsonError(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : '';
    if (message.startsWith('Server misconfigured')) {
      return jsonError(message, 500);
    }
    return jsonError('Internal server error', 500);
  }
}
