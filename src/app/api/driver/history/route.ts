import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['DRIVER', 'ADMIN']);

    const supabase = getSupabaseAdmin();

    let query = supabase
      .from('orders')
      .select(
        'id, order_number, created_at, updated_at, status, payment_status, total_cents, customer_name, customer_phone, address_json, delivery_fee_cents, notes'
      )
      .eq('type', 'DELIVERY')
      .eq('status', 'ENTREGADO')
      .gte('created_at', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString());

    // DRIVER sees only their own delivered orders; ADMIN sees all
    if (auth.role === 'DRIVER') {
      query = query.eq('driver_id', auth.userId);
    }

    const { data, error } = await query.order('updated_at', { ascending: false });

    if (error) {
      throw new Error(error.message);
    }

    return NextResponse.json({ orders: data ?? [] });
  } catch (error) {
    if (error instanceof StaffAuthError) {
      return jsonError(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : 'Unauthorized';
    const status = message.startsWith('Server misconfigured') ? 500 : 401;
    return jsonError(message, status);
  }
}
