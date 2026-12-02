import { NextRequest, NextResponse } from 'next/server';

import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: NextRequest) {
  try {
    // Step 1: Verify staff JWT — throws StaffAuthError(401) or StaffAuthError(403)
    const auth = await getStaffContext(request);

    // Step 2: Restrict to ADMIN or CAJA roles only
    ensureStaffRole(auth.role, ['ADMIN', 'CAJA']);

    // Step 3: Parse and validate body
    const payload = await request.json();
    const orderId = payload?.order_id;
    const amountCents = payload?.amount_cents;
    const method = String(payload?.method ?? 'cash').trim() || 'cash';

    if (!orderId) {
      return jsonError('order_id is required', 400);
    }
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      return jsonError('amount_cents must be a positive integer', 400);
    }

    // Step 4: Call atomic RPC
    const supabase = getSupabaseAdmin();
    const { data, error: rpcError } = await supabase.rpc('process_staff_payment', {
      p_order_id: orderId,
      p_amount_cents: amountCents,
      p_method: method,
      p_staff_user_id: auth.userId,
    });

    // Step 5: Handle RPC-level errors (Supabase/network errors)
    if (rpcError) {
      return jsonError(rpcError.message ?? 'Payment processing failed', 500);
    }

    // Step 6: Map RPC response to HTTP status
    if (!data.ok) {
      const reason: string = data.reason;

      if (reason === 'order_not_found') {
        return jsonError('Order not found', 404);
      }
      if (reason === 'already_paid') {
        return jsonError('Order is already paid', 409);
      }
      if (reason === 'order_cancelled') {
        return jsonError('Order is cancelled', 409);
      }
      if (reason === 'amount_mismatch') {
        return NextResponse.json(
          { error: 'Amount does not match order total', expected: data.expected },
          { status: 422 }
        );
      }
      if (reason === 'invalid_method') {
        return jsonError('Invalid payment method', 400);
      }
      if (reason === 'invalid_amount') {
        return jsonError('Invalid payment amount', 400);
      }
      if (reason === 'unauthorized') {
        return jsonError('Insufficient role for payment processing', 403);
      }
      // Catch-all for unexpected reason values
      return jsonError(data.error ?? 'Payment failed', 500);
    }

    return NextResponse.json(
      { ok: true, payment_id: data.payment_id, finalize_warning: data.finalize_warning ?? null },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof StaffAuthError) {
      return jsonError(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : 'Unexpected error';
    return jsonError(message, 500);
  }
}
