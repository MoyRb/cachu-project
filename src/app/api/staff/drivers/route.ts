import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['ADMIN']);

    const supabase = getSupabaseAdmin();

    const { data: driverRows, error: listError } = await supabase
      .from('staff_roles')
      .select('user_id')
      .eq('role', 'DRIVER')
      .eq('is_active', true);

    if (listError) {
      throw new Error(listError.message);
    }

    const rows = driverRows ?? [];

    const drivers = await Promise.all(
      rows.map(async (row: { user_id: string }) => {
        const { data, error } = await supabase.auth.admin.getUserById(row.user_id);
        const email = (!error && data?.user?.email) ? data.user.email : '';
        return { id: row.user_id, email };
      })
    );

    return NextResponse.json({ drivers });
  } catch (error) {
    if (error instanceof StaffAuthError) {
      return jsonError(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : 'Internal error';
    const status = message.startsWith('Server misconfigured') ? 500 : 401;
    return jsonError(message, status);
  }
}
