import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError, type StaffRole } from '@/lib/staff-auth';
import { buildTicketText } from '@/lib/printing/ticket';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

// Roles that may see customer personal data (name, phone, address) on the ticket.
const PERSONAL_DATA_ROLES: StaffRole[] = ['ADMIN', 'CAJA', 'EMPAQUETADO'];

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['ADMIN', 'CAJA', 'PLANCHA', 'FREIDORA', 'EMPAQUETADO']);

    const { id } = await params;
    const orderId = Number(id);
    if (!Number.isInteger(orderId)) {
      return jsonError('Invalid order id');
    }

    const supabase = getSupabaseAdmin();

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .select(
        'order_number, type, status, created_at, notes, delivery_fee_cents, total_cents, customer_name, customer_phone, address_json'
      )
      .eq('id', orderId)
      .single();

    if (orderError || !order) {
      return jsonError('Not found', 404);
    }

    const { data: items, error: itemsError } = await supabase
      .from('order_items')
      .select('name_snapshot, qty, station, price_cents_snapshot, notes')
      .eq('order_id', orderId);

    if (itemsError) {
      throw new Error(itemsError.message);
    }

    const includePersonalData = PERSONAL_DATA_ROLES.includes(auth.role);

    const ticket_text = buildTicketText({
      order_number: Number(order.order_number),
      type: order.type,
      status: order.status,
      created_at: order.created_at,
      items: items ?? [],
      notes: order.notes,
      delivery_fee_cents: order.delivery_fee_cents,
      total_cents: order.total_cents,
      customer_name: includePersonalData ? (order.customer_name as string | null) : null,
      customer_phone: includePersonalData ? (order.customer_phone as string | null) : null,
      address_json: includePersonalData ? order.address_json : null,
    });

    return NextResponse.json({ ticket_text });
  } catch (error) {
    if (error instanceof StaffAuthError) {
      return jsonError(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : 'Unauthorized';
    const status = message.startsWith('Server misconfigured') ? 500 : 401;
    return jsonError(message, status);
  }
}
