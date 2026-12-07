"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { AuditLogPanel } from "./AuditLogPanel";
import { CustomizationEditor } from "./CustomizationEditor";
import { ImageUpload } from "./ImageUpload";
import type { CustomizationConfig } from "@/lib/customization";
import type { Category } from "./CategoryList";

export interface ProductData {
  id?: number;
  name: string;
  description: string;
  price_cents: number;
  category_id: number;
  station: "PLANCHA" | "FREIDORA";
  customization_config: CustomizationConfig;
  is_available: boolean;
  is_archived: boolean;
  sort_order: number;
  image_url: string | null;
}

interface Props {
  initial?: Partial<ProductData>;
  categories: Category[];
  accessToken: string;
  onSaved?: (product: ProductData) => void;
}

const STATIONS = [
  { value: "PLANCHA", label: "Plancha" },
  { value: "FREIDORA", label: "Freidora" },
] as const;

const EMPTY: ProductData = {
  name: "",
  description: "",
  price_cents: 0,
  category_id: 0,
  station: "PLANCHA",
  customization_config: { type: "none" },
  is_available: true,
  is_archived: false,
  sort_order: 0,
  image_url: null,
};

export function ProductForm({ initial, categories, accessToken, onSaved }: Props) {
  const router = useRouter();
  const [form, setForm] = useState<ProductData>({ ...EMPTY, ...initial });
  const [priceInput, setPriceInput] = useState(() =>
    initial?.price_cents !== undefined ? (initial.price_cents / 100).toFixed(2) : "0.00"
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);

  const isEdit = Boolean(form.id);

  const priceToCents = (val: string): number => {
    const n = parseFloat(val.replace(",", "."));
    if (isNaN(n) || n < 0) return 0;
    return Math.round(n * 100);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload = {
        ...form,
        price_cents: priceToCents(priceInput),
      };
      const url = isEdit ? `/api/staff/products/${form.id}` : "/api/staff/products";
      const method = isEdit ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json() as { data?: ProductData; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Error al guardar");
      if (onSaved && data.data) onSaved(data.data);
      if (!isEdit) router.push(`/staff/productos/${(data.data as { id?: number })?.id ?? ""}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async () => {
    if (!form.id) return;
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/staff/products/${form.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ is_archived: !form.is_archived }),
      });
      const data = await res.json() as { data?: ProductData; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Error");
      if (data.data) setForm((prev) => ({ ...prev, is_archived: data.data!.is_archived }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-sm font-semibold text-muted">Nombre *</label>
          <Input
            required
            maxLength={120}
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="Nombre del producto"
          />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-semibold text-muted">Precio (MXN) *</label>
          <Input
            required
            type="number"
            min={0}
            step={0.01}
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
            placeholder="0.00"
          />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-semibold text-muted">Categoría *</label>
          <select
            required
            className="h-12 w-full rounded-2xl border border-border bg-surface-2 px-4 text-base text-ink"
            value={form.category_id || ""}
            onChange={(e) => setForm((prev) => ({ ...prev, category_id: Number(e.target.value) }))}
          >
            <option value="">Selecciona...</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-sm font-semibold text-muted">Estación *</label>
          <select
            required
            className="h-12 w-full rounded-2xl border border-border bg-surface-2 px-4 text-base text-ink"
            value={form.station}
            onChange={(e) => setForm((prev) => ({ ...prev, station: e.target.value as "PLANCHA" | "FREIDORA" }))}
          >
            {STATIONS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-semibold text-muted">Descripción</label>
          <textarea
            maxLength={500}
            className="h-24 w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-base text-ink resize-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta/60"
            value={form.description}
            onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
            placeholder="Descripción opcional"
          />
        </div>
      </div>

      <div className="flex items-center gap-4">
        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            checked={form.is_available}
            onChange={(e) => setForm((prev) => ({ ...prev, is_available: e.target.checked }))}
            className="h-4 w-4 rounded"
          />
          Disponible
        </label>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-semibold text-muted">Personalización</label>
        <CustomizationEditor
          value={form.customization_config}
          onChange={(cfg) => setForm((prev) => ({ ...prev, customization_config: cfg }))}
        />
      </div>

      {isEdit && form.id && (
        <div className="space-y-2">
          <label className="text-sm font-semibold text-muted">Foto</label>
          <ImageUpload
            productId={form.id}
            currentImageUrl={form.image_url}
            accessToken={accessToken}
            onUploaded={(url) => setForm((prev) => ({ ...prev, image_url: url }))}
            onRemoved={() => setForm((prev) => ({ ...prev, image_url: null }))}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-3 pt-2">
        <Button type="submit" disabled={saving}>
          {saving ? "Guardando..." : isEdit ? "Guardar cambios" : "Crear producto"}
        </Button>

        {isEdit && (
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleArchiveToggle()}
              disabled={saving}
            >
              {form.is_archived ? "Restaurar producto" : "Archivar producto"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setShowLog((prev) => !prev)}
            >
              {showLog ? "Ocultar historial" : "Ver historial"}
            </Button>
          </>
        )}
      </div>

      {showLog && isEdit && form.id && (
        <div className="space-y-2 pt-2">
          <p className="text-sm font-semibold text-muted">Historial de cambios</p>
          <AuditLogPanel productId={form.id} accessToken={accessToken} />
        </div>
      )}
    </form>
  );
}
