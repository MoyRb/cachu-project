"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { TopBar } from "@/components/ui/TopBar";
import { ProductForm, type ProductData } from "@/components/admin/ProductForm";
import { useStaffSession } from "@/hooks/useStaffSession";
import type { Category } from "@/components/admin/CategoryList";

export default function EditProductoPage() {
  const { id } = useParams<{ id: string }>();
  const { accessToken, isLoading } = useStaffSession();
  const [product, setProduct] = useState<ProductData | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken || !id) return;
    setLoading(true);
    setError(null);
    try {
      const [productRes, catRes] = await Promise.all([
        fetch(`/api/staff/products/${id}`, { headers: { Authorization: `Bearer ${accessToken}` } }),
        fetch("/api/staff/categories", { headers: { Authorization: `Bearer ${accessToken}` } }),
      ]);
      const productData = await productRes.json() as { data?: ProductData; error?: string };
      const catData = await catRes.json() as { data?: Category[]; error?: string };
      if (!productRes.ok) throw new Error(productData.error ?? "Producto no encontrado");
      setProduct(productData.data ?? null);
      setCategories(catData.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar");
    } finally {
      setLoading(false);
    }
  }, [accessToken, id]);

  useEffect(() => {
    if (!isLoading && accessToken) void load();
  }, [isLoading, accessToken, load]);

  if (isLoading || loading) return <p className="p-8 text-sm text-muted">Cargando...</p>;
  if (error) return <p className="p-8 text-sm font-semibold text-rose-700">{error}</p>;
  if (!product || !accessToken) return null;

  return (
    <main className="min-h-screen bg-transparent px-6 py-8">
      <div className="mx-auto w-full max-w-2xl space-y-6">
        <TopBar>
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-muted">Menú</p>
            <h1 className="text-3xl font-bold text-ink truncate">{product.name}</h1>
          </div>
          <Link
            href="/staff/productos"
            className="inline-flex h-11 items-center rounded-full border border-cta/70 px-5 text-base font-semibold text-ink hover:bg-cta/15"
          >
            Volver
          </Link>
        </TopBar>

        <div className="rounded-2xl border border-border bg-surface-2 p-6">
          <ProductForm
            initial={product}
            categories={categories}
            accessToken={accessToken}
            onSaved={(updated) => setProduct((prev) => (prev ? { ...prev, ...updated } : prev))}
          />
        </div>
      </div>
    </main>
  );
}
