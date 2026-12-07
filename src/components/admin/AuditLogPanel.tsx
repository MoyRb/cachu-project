"use client";

import { useEffect, useState } from "react";

interface LogEntry {
  id: number;
  admin_id: string;
  action: string;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  created_at: string;
}

interface Props {
  productId: number;
  accessToken: string;
}

export function AuditLogPanel({ productId, accessToken }: Props) {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/staff/products/${productId}/log`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then((r) => r.json())
      .then((data: { data?: LogEntry[]; error?: string }) => {
        if (cancelled) return;
        if (data.error) throw new Error(data.error);
        setEntries(data.data ?? []);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [productId, accessToken]);

  if (loading) return <p className="text-sm text-muted">Cargando historial...</p>;
  if (error) return <p className="text-sm font-semibold text-rose-700">{error}</p>;
  if (entries.length === 0) return <p className="text-sm text-muted">Sin cambios registrados.</p>;

  return (
    <div className="space-y-2">
      {entries.map((entry) => (
        <div key={entry.id} className="rounded-xl border border-border bg-surface-2 px-4 py-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-cta">{entry.action}</span>
            <span className="text-muted">
              {new Date(entry.created_at).toLocaleString("es-MX", { timeZone: "America/Mexico_City" })}
            </span>
          </div>
          {entry.old_value && (
            <p className="text-muted">Antes: {JSON.stringify(entry.old_value)}</p>
          )}
          {entry.new_value && (
            <p className="text-ink">Después: {JSON.stringify(entry.new_value)}</p>
          )}
        </div>
      ))}
    </div>
  );
}
