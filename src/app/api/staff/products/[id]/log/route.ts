import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['ADMIN']);
    const supabase = getSupabaseAdmin();
    const { id } = await params;
    const productId = Number(id);
    if (!Number.isInteger(productId) || productId <= 0) return jsonError('Invalid product id');

    const { data, error } = await supabase
      .from('product_admin_log')
      .select('id,product_id,admin_id,action,old_value,new_value,created_at')
      .eq('product_id', productId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ data: data ?? [] });
  } catch (err) {
    if (err instanceof StaffAuthError) return jsonError(err.message, err.statusCode);
    return jsonError('Server error', 500);
  }
}
