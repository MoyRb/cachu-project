"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TopBar } from "@/components/ui/TopBar";
import { Badge } from "@/components/ui/Badge";
import { useStaffSession } from "@/hooks/useStaffSession";
import type { CustomizationConfig } from "@/lib/customization";

interface Product {
  id: number;
  name: string;
  description?: string | null;
  price_cents: number;
  station: "PLANCHA" | "FREIDORA";
  is_available: boolean;
  is_archived: boolean;
  image_url?: string | null;
  customization_config?: CustomizationConfig | null;
  category?: { id: number; name: string } | null;
}

type FilterTab = "all" | "available" | "unavailable" | "archived";

const TAB_LABELS: Record<FilterTab, string> = {
  all: "Todos",
  available: "Disponibles",
  unavailable: "Agotados",
  archived: "Archivados",
};

const formatPrice = (cents: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: 2 }).format(cents / 100);

export default function ProductosPage() {
  const { accessToken, isLoading: sessionLoading } = useStaffSession();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<FilterTab>("all");
  const [categoryFilter, setCategoryFilter] = useState<number | "">("");
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const categories = [...new Map(
    products.filter((p) => p.category).map((p) => [p.category!.id, p.category!])
  ).values()];

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/staff/products", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = await res.json() as { data?: Product[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Error");
      setProducts(data.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar productos");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!sessionLoading && accessToken) void load();
  }, [sessionLoading, accessToken, load]);

  const toggleAvailability = async (product: Product) => {
    if (!accessToken) return;
    setTogglingId(product.id);
    try {
      await fetch(`/api/staff/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ is_available: !product.is_available }),
      });
      await load();
    } finally {
      setTogglingId(null);
    }
  };

  const filtered = products.filter((p) => {
    if (search && !p.name.toLowerCase().includes(search.toLowerCase())) return false;
    if (categoryFilter !== "" && p.category?.id !== categoryFilter) return false;
    if (tab === "available") return p.is_available && !p.is_archived;
    if (tab === "unavailable") return !p.is_available && !p.is_archived;
    if (tab === "archived") return p.is_archived;
    return true;
  });

  return (
    <main className="min-h-screen bg-transparent px-6 py-8">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <TopBar className="gap-6">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-muted">Admin</p>
            <h1 className="text-3xl font-bold text-ink">Gestión de Menú</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/staff/categorias"
              className="inline-flex h-11 items-center rounded-full border border-cta/70 px-5 text-base font-semibold text-ink hover:bg-cta/15"
            >
              Categorías
            </Link>
            <Link
              href="/staff/productos/nuevo"
              className="inline-flex h-11 items-center rounded-full bg-cta px-5 text-base font-semibold text-on-primary hover:bg-cta-hover"
            >
              + Nuevo producto
            </Link>
            <Link
              href="/caja"
              className="inline-flex h-11 items-center rounded-full border border-cta/70 px-5 text-base font-semibold text-ink hover:bg-cta/15"
            >
              Volver a Caja
            </Link>
          </div>
        </TopBar>

        <div className="flex flex-wrap gap-3">
          <input
            type="search"
            placeholder="Buscar por nombre..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 rounded-full border border-border bg-surface-2 px-4 text-sm text-ink placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta/60"
          />
          <select
            className="h-11 rounded-full border border-border bg-surface-2 px-4 text-sm text-ink"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value === "" ? "" : Number(e.target.value))}
          >
            <option value="">Todas las categorías</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div className="flex gap-2">
          {(Object.keys(TAB_LABELS) as FilterTab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${tab === t ? "bg-cta text-on-primary" : "border border-border text-muted hover:bg-cta/10"}`}
            >
              {TAB_LABELS[t]}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-muted">Cargando productos...</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((product) => (
              <div
                key={product.id}
                className={`flex flex-col gap-3 rounded-2xl border border-border bg-surface-2 p-4 ${product.is_archived ? "opacity-60" : ""}`}
              >
                <div className="flex items-start gap-3">
                  {product.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={product.image_url}
                      alt={product.name}
                      className="h-14 w-14 rounded-xl object-cover"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-ink truncate">{product.name}</p>
                    <p className="text-sm text-muted">{product.category?.name ?? "—"}</p>
                    <p className="text-sm font-semibold text-cta">{formatPrice(product.price_cents)}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {product.is_archived ? (
                    <Badge variant="urgent">Archivado</Badge>
                  ) : product.is_available ? (
                    <Badge variant="ready">Disponible</Badge>
                  ) : (
                    <Badge variant="prep">Agotado</Badge>
                  )}
                </div>
                <div className="flex gap-2">
                  <Link
                    href={`/staff/productos/${product.id}`}
                    className="flex-1 inline-flex h-10 items-center justify-center rounded-full border border-cta/70 text-sm font-semibold text-ink hover:bg-cta/15"
                  >
                    Editar
                  </Link>
                  {!product.is_archived && (
                    <Button
                      size="md"
                      variant="secondary"
                      type="button"
                      disabled={togglingId === product.id}
                      onClick={() => void toggleAvailability(product)}
                    >
                      {product.is_available ? "Agotar" : "Activar"}
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <p className="col-span-full text-sm text-muted">No hay productos con los filtros seleccionados.</p>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
