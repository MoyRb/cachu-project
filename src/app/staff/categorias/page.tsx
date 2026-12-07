"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { TopBar } from "@/components/ui/TopBar";
import { CategoryList, type Category } from "@/components/admin/CategoryList";
import { useStaffSession } from "@/hooks/useStaffSession";

export default function CategoriasPage() {
  const { accessToken, isLoading } = useStaffSession();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/staff/categories", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = await res.json() as { data?: Category[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Error");
      setCategories(data.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar categorías");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!isLoading && accessToken) void load();
  }, [isLoading, accessToken, load]);

  if (isLoading) return null;

  return (
    <main className="min-h-screen bg-transparent px-6 py-8">
      <div className="mx-auto w-full max-w-2xl space-y-6">
        <TopBar>
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-muted">Menú</p>
            <h1 className="text-3xl font-bold text-ink">Categorías</h1>
          </div>
          <Link
            href="/staff/productos"
            className="inline-flex h-11 items-center rounded-full border border-cta/70 px-5 text-base font-semibold text-ink hover:bg-cta/15"
          >
            Productos
          </Link>
        </TopBar>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-muted">Cargando categorías...</p>
        ) : accessToken ? (
          <div className="rounded-2xl border border-border bg-surface-2 p-6">
            <CategoryList
              categories={categories}
              accessToken={accessToken}
              onChanged={() => void load()}
            />
          </div>
        ) : null}
      </div>
    </main>
  );
}
