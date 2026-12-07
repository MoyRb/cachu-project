import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';
import { validateCategory } from '../products/product-validation';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['ADMIN']);
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from('categories')
      .select('id,name,sort_order')
      .order('sort_order', { ascending: true });

    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ data: data ?? [] });
  } catch (err) {
    if (err instanceof StaffAuthError) return jsonError(err.message, err.statusCode);
    return jsonError('Server error', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['ADMIN']);
    const supabase = getSupabaseAdmin();

    const body = await request.json() as Record<string, unknown>;
    const input = {
      name: String(body.name ?? '').trim(),
      sort_order: Number.isInteger(body.sort_order) ? Number(body.sort_order) : 0,
    };

    const validationErr = validateCategory(input);
    if (validationErr) return jsonError(validationErr);

    // Check uniqueness
    const { data: existing } = await supabase
      .from('categories')
      .select('id')
      .ilike('name', input.name)
      .maybeSingle();
    if (existing) return jsonError('A category with that name already exists');

    const { data, error } = await supabase
      .from('categories')
      .insert({ name: input.name, sort_order: input.sort_order })
      .select('id,name,sort_order')
      .single();

    if (error || !data) return jsonError(error?.message ?? 'Failed to create category', 500);
    return NextResponse.json({ data }, { status: 201 });
  } catch (err) {
    if (err instanceof StaffAuthError) return jsonError(err.message, err.statusCode);
    return jsonError('Server error', 500);
  }
}
