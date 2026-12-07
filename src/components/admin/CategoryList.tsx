"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export interface Category {
  id: number;
  name: string;
  sort_order: number;
}

interface Props {
  categories: Category[];
  accessToken: string;
  onChanged: () => void;
}

export function CategoryList({ categories, accessToken, onChanged }: Props) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` };

  const startEdit = (cat: Category) => {
    setEditingId(cat.id);
    setEditName(cat.name);
  };

  const saveEdit = async (id: number) => {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/staff/categories/${id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ name: editName }),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Error al guardar");
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  const reorder = async (id: number, direction: "up" | "down") => {
    const sorted = [...categories].sort((a, b) => a.sort_order - b.sort_order);
    const idx = sorted.findIndex((c) => c.id === id);
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= sorted.length) return;

    const a = sorted[idx];
    const b = sorted[targetIdx];
    setError(null);
    setSaving(true);
    try {
      await Promise.all([
        fetch(`/api/staff/categories/${a.id}`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ sort_order: b.sort_order }),
        }),
        fetch(`/api/staff/categories/${b.id}`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ sort_order: a.sort_order }),
        }),
      ]);
      onChanged();
    } catch {
      setError("Error al reordenar");
    } finally {
      setSaving(false);
    }
  };

  const createCategory = async () => {
    const name = newName.trim();
    if (!name) return;
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/staff/categories", {
        method: "POST",
        headers,
        body: JSON.stringify({ name, sort_order: categories.length }),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Error al crear");
      setNewName("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  const sorted = [...categories].sort((a, b) => a.sort_order - b.sort_order);

  return (
    <div className="space-y-3">
      {error && <p className="text-sm font-semibold text-rose-700">{error}</p>}
      {sorted.map((cat, idx) => (
        <div key={cat.id} className="flex items-center gap-3 rounded-2xl border border-border bg-surface-2 px-4 py-3">
          {editingId === cat.id ? (
            <>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="flex-1"
              />
              <Button size="md" onClick={() => void saveEdit(cat.id)} disabled={saving}>
                Guardar
              </Button>
              <Button size="md" variant="secondary" onClick={() => setEditingId(null)} disabled={saving}>
                Cancelar
              </Button>
            </>
          ) : (
            <>
              <span className="flex-1 font-semibold text-ink">{cat.name}</span>
              <Button size="md" variant="ghost" onClick={() => startEdit(cat)}>Renombrar</Button>
              <Button size="md" variant="ghost" onClick={() => void reorder(cat.id, "up")} disabled={idx === 0 || saving}>↑</Button>
              <Button size="md" variant="ghost" onClick={() => void reorder(cat.id, "down")} disabled={idx === sorted.length - 1 || saving}>↓</Button>
            </>
          )}
        </div>
      ))}

      <div className="flex gap-2 pt-2">
        <Input
          placeholder="Nueva categoría"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void createCategory(); }}
        />
        <Button onClick={() => void createCategory()} disabled={saving || !newName.trim()}>
          Agregar
        </Button>
      </div>
    </div>
  );
}
