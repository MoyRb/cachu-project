import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, StaffAuthError } from '@/lib/staff-auth';
import { validateKioskRequest } from '@/lib/kiosk-auth';

const PRINT_TYPES = ['customer', 'packaging'] as const;

type PrintType = (typeof PRINT_TYPES)[number];

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

const getColumnByType = (type: PrintType) =>
  type === 'customer' ? 'printed_customer_at' : 'printed_packaging_at';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const orderId = Number(id);
    if (!Number.isInteger(orderId)) {
      return jsonError('Invalid order id');
    }

    const { type } = (await request.json()) as { type?: PrintType };
    if (!type || !PRINT_TYPES.includes(type)) {
      return jsonError('Invalid print type');
    }

    const supabase = getSupabaseAdmin();

    if (type === 'customer') {
      // Try kiosk token first
      const isKiosk = validateKioskRequest(request);
      if (isKiosk) {
        // Kiosk can only print its own orders (customer_id IS NULL)
        const { data: orderCheck, error: orderCheckError } = await supabase
          .from('orders')
          .select('id, customer_id')
          .eq('id', orderId)
          .single();
        if (orderCheckError || !orderCheck) {
          return jsonError('Not found', 404);
        }
        if (orderCheck.customer_id !== null) {
          return jsonError('Forbidden', 403);
        }
        // Kiosk authorized — fall through to update logic below
      } else {
        // No valid kiosk token — require staff JWT
        await getStaffContext(request);
        // If getStaffContext throws, it propagates to catch block
      }
    } else {
      // type === 'packaging': staff JWT only
      await getStaffContext(request);
    }

    const column = getColumnByType(type);

    const { data: row, error } = await supabase
      .from('orders')
      .select('id, printed_customer_at, printed_packaging_at')
      .eq('id', orderId)
      .single();

    if (error || !row) {
      return jsonError('Not found', 404);
    }

    const alreadyPrinted =
      type === 'customer' ? Boolean(row.printed_customer_at) : Boolean(row.printed_packaging_at);

    if (!alreadyPrinted) {
      const { error: updateError } = await supabase
        .from('orders')
        .update({ [column]: new Date().toISOString() })
        .eq('id', orderId)
        .is(column, null);
      if (updateError) {
        throw new Error(updateError.message);
      }
    }

    const { data: updated, error: updatedError } = await supabase
      .from('orders')
      .select('printed_customer_at, printed_packaging_at')
      .eq('id', orderId)
      .single();

    if (updatedError || !updated) {
      return jsonError('Not found', 404);
    }

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof StaffAuthError) {
      return jsonError(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : 'Unauthorized';
    const status =
      message === 'Forbidden'
        ? 403
        : message.startsWith('Server misconfigured')
          ? 500
          : 401;
    return jsonError(message, status);
  }
}
