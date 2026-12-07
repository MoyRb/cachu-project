import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';
import { validateProduct } from './product-validation';
import type { CustomizationConfig } from '@/lib/customization';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

async function writeLog(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  productId: number,
  adminId: string,
  action: string,
  oldValue: Record<string, unknown> | null,
  newValue: Record<string, unknown> | null
) {
  await supabase.from('product_admin_log').insert({
    product_id: productId,
    admin_id: adminId,
    action,
    old_value: oldValue,
    new_value: newValue,
  });
}

export async function GET(request: NextRequest) {
  try {
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['ADMIN']);
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from('products')
      .select('id,name,description,price_cents,station,is_available,image_url,is_archived,customization_config,sort_order,category_id,category:categories(id,name)')
      .order('id', { ascending: true });

    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ data });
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

    const body = await request.json() as {
      name?: unknown;
      description?: unknown;
      price_cents?: unknown;
      category_id?: unknown;
      station?: unknown;
      customization_config?: unknown;
      is_available?: unknown;
      sort_order?: unknown;
      image_url?: unknown;
    };

    const input = {
      name: String(body.name ?? '').trim(),
      description: typeof body.description === 'string' ? body.description : '',
      price_cents: Number(body.price_cents),
      category_id: Number(body.category_id),
      station: String(body.station ?? '') as 'PLANCHA' | 'FREIDORA',
      customization_config: (body.customization_config ?? { type: 'none' }) as CustomizationConfig,
      is_available: body.is_available !== false,
      sort_order: typeof body.sort_order === 'number' ? body.sort_order : 0,
      image_url: typeof body.image_url === 'string' ? body.image_url : null,
    };

    const validationErr = validateProduct(input);
    if (validationErr) return jsonError(validationErr);

    if (!Number.isInteger(input.category_id) || input.category_id <= 0) {
      return jsonError('category_id must be a positive integer');
    }

    const { data: cat, error: catErr } = await supabase
      .from('categories')
      .select('id')
      .eq('id', input.category_id)
      .single();
    if (catErr || !cat) return jsonError('category_id does not exist');

    const { data: product, error: insertErr } = await supabase
      .from('products')
      .insert({
        name: input.name,
        description: input.description || null,
        price_cents: input.price_cents,
        category_id: input.category_id,
        station: input.station,
        customization_config: input.customization_config,
        is_available: input.is_available,
        is_archived: false,
        sort_order: input.sort_order,
        image_url: input.image_url,
      })
      .select('id,name,price_cents,station,is_available,is_archived,customization_config')
      .single();

    if (insertErr || !product) return jsonError(insertErr?.message ?? 'Failed to create product', 500);

    await writeLog(supabase, product.id, auth.userId, 'created', null, { name: input.name, price_cents: input.price_cents });

    return NextResponse.json({ data: product }, { status: 201 });
  } catch (err) {
    if (err instanceof StaffAuthError) return jsonError(err.message, err.statusCode);
    return jsonError('Server error', 500);
  }
}
