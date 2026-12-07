"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";

interface Props {
  productId: number;
  currentImageUrl?: string | null;
  accessToken: string;
  onUploaded: (url: string) => void;
  onRemoved: () => void;
}

export function ImageUpload({ productId, currentImageUrl, accessToken, onUploaded, onRemoved }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/staff/products/${productId}/image`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      });
      const data = await res.json() as { image_url?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Error al subir imagen");
      onUploaded(data.image_url ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al subir imagen");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleRemove = async () => {
    setError(null);
    setUploading(true);
    try {
      const res = await fetch(`/api/staff/products/${productId}/image`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        const data = await res.json() as { error?: string };
        throw new Error(data.error ?? "Error al eliminar imagen");
      }
      onRemoved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al eliminar imagen");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3">
      {currentImageUrl && (
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={currentImageUrl}
            alt="Imagen del producto"
            className="h-20 w-20 rounded-xl object-cover"
          />
          <Button type="button" variant="secondary" size="md" onClick={handleRemove} disabled={uploading}>
            Eliminar foto
          </Button>
        </div>
      )}
      <div>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFileChange}
        />
        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? "Subiendo..." : currentImageUrl ? "Cambiar foto" : "Subir foto"}
        </Button>
      </div>
      {error && <p className="text-sm font-semibold text-rose-700">{error}</p>}
    </div>
  );
}
