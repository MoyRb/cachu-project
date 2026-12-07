import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';
import { validateProduct } from '../product-validation';
import type { CustomizationConfig } from '@/lib/customization';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

const LOGGABLE_FIELDS = [
  'price_cents',
  'name',
  'is_available',
  'is_archived',
  'customization_config',
  'image_url',
  'category_id',
  'sort_order',
] as const;

type LoggableField = (typeof LOGGABLE_FIELDS)[number];

async function writeChangeLogs(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  productId: number,
  adminId: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>
) {
  for (const field of LOGGABLE_FIELDS) {
    if (before[field] === undefined && after[field] === undefined) continue;
    // Simple JSON comparison
    if (JSON.stringify(before[field]) === JSON.stringify(after[field])) continue;

    const actionMap: Record<LoggableField, string> = {
      price_cents: 'price_changed',
      name: 'name_changed',
      is_available: 'availability_changed',
      is_archived: after[field] ? 'archived' : 'restored',
      customization_config: 'customization_changed',
      image_url: 'image_changed',
      category_id: 'category_changed',
      sort_order: 'sort_order_changed',
    };

    await supabase.from('product_admin_log').insert({
      product_id: productId,
      admin_id: adminId,
      action: actionMap[field],
      old_value: { [field]: before[field] },
      new_value: { [field]: after[field] },
    });
  }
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
      .from('products')
      .select('id,name,description,price_cents,station,is_available,image_url,is_archived,customization_config,sort_order,category_id,category:categories(id,name)')
      .eq('id', productId)
      .single();

    if (error || !data) return jsonError('Product not found', 404);
    return NextResponse.json({ data });
  } catch (err) {
    if (err instanceof StaffAuthError) return jsonError(err.message, err.statusCode);
    return jsonError('Server error', 500);
  }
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
    const productId = Number(id);
    if (!Number.isInteger(productId) || productId <= 0) return jsonError('Invalid product id');

    const { data: existing, error: fetchErr } = await supabase
      .from('products')
      .select('id,name,description,price_cents,station,is_available,image_url,is_archived,customization_config,sort_order,category_id')
      .eq('id', productId)
      .single();

    if (fetchErr || !existing) return jsonError('Product not found', 404);

    const body = await request.json() as Record<string, unknown>;

    // Build the update object — only include fields present in body
    const update: Record<string, unknown> = {};

    if ('name' in body) update.name = String(body.name ?? '').trim();
    if ('description' in body) update.description = typeof body.description === 'string' ? body.description : null;
    if ('price_cents' in body) update.price_cents = Number(body.price_cents);
    if ('category_id' in body) update.category_id = Number(body.category_id);
    if ('station' in body) update.station = String(body.station ?? '');
    if ('is_available' in body) update.is_available = Boolean(body.is_available);
    if ('is_archived' in body) update.is_archived = Boolean(body.is_archived);
    if ('customization_config' in body) update.customization_config = body.customization_config as CustomizationConfig;
    if ('sort_order' in body) update.sort_order = Number(body.sort_order);
    if ('image_url' in body) update.image_url = body.image_url ?? null;

    if (Object.keys(update).length === 0) return jsonError('No fields to update');

    // Validate fields that are present
    const merged = { ...existing, ...update };
    const validationErr = validateProduct({
      name: String(merged.name ?? ''),
      description: typeof merged.description === 'string' ? merged.description : '',
      price_cents: Number(merged.price_cents),
      category_id: Number(merged.category_id),
      station: String(merged.station ?? '') as 'PLANCHA' | 'FREIDORA',
      customization_config: merged.customization_config as CustomizationConfig | undefined,
    });
    if (validationErr) return jsonError(validationErr);

    if ('category_id' in update) {
      const catId = Number(update.category_id);
      if (!Number.isInteger(catId) || catId <= 0) return jsonError('category_id must be a positive integer');
      const { data: cat } = await supabase.from('categories').select('id').eq('id', catId).single();
      if (!cat) return jsonError('category_id does not exist');
    }

    const { data: updated, error: updateErr } = await supabase
      .from('products')
      .update(update)
      .eq('id', productId)
      .select('id,name,description,price_cents,station,is_available,image_url,is_archived,customization_config,sort_order,category_id')
      .single();

    if (updateErr || !updated) return jsonError(updateErr?.message ?? 'Failed to update product', 500);

    await writeChangeLogs(
      supabase,
      productId,
      auth.userId,
      existing as unknown as Record<string, unknown>,
      updated as unknown as Record<string, unknown>
    );

    return NextResponse.json({ data: updated });
  } catch (err) {
    if (err instanceof StaffAuthError) return jsonError(err.message, err.statusCode);
    return jsonError('Server error', 500);
  }
}
