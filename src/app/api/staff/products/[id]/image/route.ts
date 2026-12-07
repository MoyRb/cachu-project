import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(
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

    const { data: product, error: fetchErr } = await supabase
      .from('products')
      .select('id,image_url')
      .eq('id', productId)
      .single();
    if (fetchErr || !product) return jsonError('Product not found', 404);

    const formData = await request.formData();
    const file = formData.get('file');
    if (!file || !(file instanceof Blob)) return jsonError('file is required');

    if (!ALLOWED_MIME.includes(file.type)) {
      return jsonError(`File type ${file.type} not allowed. Use JPEG, PNG, or WebP`);
    }
    if (file.size > MAX_SIZE_BYTES) {
      return jsonError('File size must be 5 MB or less');
    }

    const ext = file.type.split('/')[1] ?? 'jpg';
    const uuid = crypto.randomUUID();
    const path = `${productId}/${uuid}.${ext}`;

    const buffer = Buffer.from(await file.arrayBuffer());
    const { error: uploadErr } = await supabase.storage
      .from('product-images')
      .upload(path, buffer, { contentType: file.type, upsert: false });

    if (uploadErr) return jsonError(uploadErr.message, 500);

    const { data: { publicUrl } } = supabase.storage.from('product-images').getPublicUrl(path);

    // Delete old image if present and not shared
    if (product.image_url) {
      const { count } = await supabase
        .from('products')
        .select('id', { count: 'exact', head: true })
        .eq('image_url', product.image_url);
      if (count === 1) {
        // Safe to delete — only this product uses it
        const oldPath = product.image_url.split('/product-images/')[1];
        if (oldPath) {
          await supabase.storage.from('product-images').remove([oldPath]);
        }
      }
    }

    const { error: updateErr } = await supabase
      .from('products')
      .update({ image_url: publicUrl })
      .eq('id', productId);

    if (updateErr) {
      // DB write failed — clean up the orphaned upload and report the error.
      await supabase.storage.from('product-images').remove([path]);
      return jsonError(updateErr.message, 500);
    }

    const { error: logErr } = await supabase.from('product_admin_log').insert({
      product_id: productId,
      admin_id: auth.userId,
      action: 'image_changed',
      old_value: { image_url: product.image_url },
      new_value: { image_url: publicUrl },
    });
    if (logErr) {
      return jsonError(logErr.message, 500);
    }

    return NextResponse.json({ image_url: publicUrl });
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
    const productId = Number(id);
    if (!Number.isInteger(productId) || productId <= 0) return jsonError('Invalid product id');

    const { data: product, error: fetchErr } = await supabase
      .from('products')
      .select('id,image_url')
      .eq('id', productId)
      .single();
    if (fetchErr || !product) return jsonError('Product not found', 404);
    if (!product.image_url) return jsonError('Product has no image', 400);

    // Only delete the file if no other product references this URL
    const { count } = await supabase
      .from('products')
      .select('id', { count: 'exact', head: true })
      .eq('image_url', product.image_url);
    if (count === 1) {
      const oldPath = product.image_url.split('/product-images/')[1];
      if (oldPath) {
        await supabase.storage.from('product-images').remove([oldPath]);
      }
    }

    await supabase.from('products').update({ image_url: null }).eq('id', productId);

    await supabase.from('product_admin_log').insert({
      product_id: productId,
      admin_id: auth.userId,
      action: 'image_changed',
      old_value: { image_url: product.image_url },
      new_value: { image_url: null },
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof StaffAuthError) return jsonError(err.message, err.statusCode);
    return jsonError('Server error', 500);
  }
}
