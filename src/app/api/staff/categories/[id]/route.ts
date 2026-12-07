import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['ADMIN']);
    const supabase = getSupabaseAdmin();
    const { id } = await params;
    const catId = Number(id);
    if (!Number.isInteger(catId) || catId <= 0) return jsonError('Invalid category id');

    const body = await request.json() as Record<string, unknown>;
    const update: Record<string, unknown> = {};

    if ('name' in body) {
      const name = String(body.name ?? '').trim();
      if (!name || name.length > 80) return jsonError('name must be 1-80 characters');
      update.name = name;
    }
    if ('sort_order' in body) {
      const sort = Number(body.sort_order);
      if (!Number.isInteger(sort) || sort < 0) return jsonError('sort_order must be a non-negative integer');
      update.sort_order = sort;
    }

    if (Object.keys(update).length === 0) return jsonError('No fields to update');

    const { data, error } = await supabase
      .from('categories')
      .update(update)
      .eq('id', catId)
      .select('id,name,sort_order')
      .single();

    if (error || !data) return jsonError(error?.message ?? 'Category not found', error ? 500 : 404);
    return NextResponse.json({ data });
  } catch (err) {
    if (err instanceof StaffAuthError) return jsonError(err.message, err.statusCode);
    return jsonError('Server error', 500);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['ADMIN']);
    const supabase = getSupabaseAdmin();
    const { id } = await params;
    const catId = Number(id);
    if (!Number.isInteger(catId) || catId <= 0) return jsonError('Invalid category id');

    // Block delete if products exist
    const { count } = await supabase
      .from('products')
      .select('id', { count: 'exact', head: true })
      .eq('category_id', catId);

    if (count && count > 0) {
      return jsonError(`Cannot delete category: ${count} product(s) are assigned to it`, 409);
    }

    const { error } = await supabase.from('categories').delete().eq('id', catId);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof StaffAuthError) return jsonError(err.message, err.statusCode);
    return jsonError('Server error', 500);
  }
}
