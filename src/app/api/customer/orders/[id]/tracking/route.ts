import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  // Auth: extract Bearer token
  const authHeader = request.headers.get('authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return jsonError('No autorizado.', 401);

  const supabase = getSupabaseAdmin();

  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) return jsonError('No autorizado.', 401);

  // Parse and validate orderId
  const { id } = await params;
  const orderId = Number(id);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return jsonError('Invalid order id', 400);
  }

  // Fetch order — verify customer ownership
  const { data: order } = await supabase
    .from('orders')
    .select('id, status, customer_id')
    .eq('id', orderId)
    .eq('customer_id', user.id)
    .maybeSingle();

  if (!order) {
    return jsonError('Not found', 404);
  }

  // If not in EN_REPARTO, return null location
  if (order.status !== 'EN_REPARTO') {
    return NextResponse.json({ location: null, order_status: order.status });
  }

  // Fetch driver location
  const { data: locationData } = await supabase
    .from('driver_locations')
    .select('lat, lng, updated_at')
    .eq('order_id', orderId)
    .maybeSingle();

  const location = locationData
    ? { lat: locationData.lat, lng: locationData.lng, updated_at: locationData.updated_at }
    : null;

  return NextResponse.json({ location, order_status: order.status });
}
