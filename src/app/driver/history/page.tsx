'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';

type HistoryOrder = {
  id: number;
  order_number: number;
  created_at: string;
  updated_at: string | null;
  status: string;
  payment_status: string | null;
  total_cents: number | null;
  customer_name: string | null;
  customer_phone: string | null;
  address_json: Record<string, string> | null;
  delivery_fee_cents: number | null;
  notes: string | null;
};

function formatCents(cents: number | null): string {
  if (cents == null) return '$0.00';
  return `$${(cents / 100).toFixed(2)}`;
}

function formatAddress(address: Record<string, string> | null): string {
  if (!address) return 'Sin dirección';
  return (
    [address.street, address.colonia, address.city].filter(Boolean).join(', ') ||
    address.full ||
    JSON.stringify(address)
  );
}

function formatDateTime(isoString: string | null): string {
  if (!isoString) return '—';
  return new Date(isoString).toLocaleString('es-MX', {
    timeZone: 'America/Mexico_City',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function DriverHistoryPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<HistoryOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHistory = useCallback(async (token: string) => {
    const res = await fetch('/api/driver/history', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        router.replace('/driver/login');
        return;
      }
      throw new Error('Error al cargar el historial');
    }
    const { orders: data } = await res.json();
    setOrders(data);
  }, [router]);

  useEffect(() => {
    supabaseBrowser.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) {
        router.replace('/driver/login');
        return;
      }
      try {
        await fetchHistory(session.access_token);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error desconocido');
      } finally {
        setLoading(false);
      }
    });
  }, [router, fetchHistory]);

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-transparent">
        <p className="text-muted text-sm">Cargando historial…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-transparent px-4 py-6">
      <div className="mx-auto max-w-lg space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-ink">Historial de entregas</h1>
          <div className="flex items-center gap-3">
            <Link href="/driver/orders" className="text-xs text-muted underline">
              Volver
            </Link>
            <button
              type="button"
              className="text-xs text-muted underline"
              onClick={() => {
                void supabaseBrowser.auth.signOut().then(() => {
                  router.replace('/driver/login');
                });
              }}
            >
              Cerrar sesión
            </button>
          </div>
        </div>

        <p className="text-xs text-muted">Entregas completadas en los últimos 30 días.</p>

        {error && (
          <p className="rounded-lg bg-red-900/30 px-3 py-2 text-sm text-red-400">{error}</p>
        )}

        {orders.length === 0 ? (
          <p className="rounded-lg border border-line bg-surface px-4 py-6 text-center text-sm text-muted">
            No hay entregas completadas en los últimos 30 días.
          </p>
        ) : (
          orders.map((order) => (
            <div
              key={order.id}
              className="rounded-lg border border-line bg-surface p-4 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink">#{order.order_number}</span>
                <span className="rounded px-2 py-0.5 text-xs font-semibold bg-green-900/30 text-green-400">
                  Entregado
                </span>
              </div>

              {order.customer_name && (
                <p className="text-sm text-ink">{order.customer_name}</p>
              )}

              <p className="text-sm text-muted">{formatAddress(order.address_json)}</p>

              {order.notes && (
                <p className="text-xs text-muted italic">Nota: {order.notes}</p>
              )}

              <div className="flex items-center justify-between pt-1">
                <span className="text-sm font-semibold text-ink">
                  {formatCents(order.total_cents)}
                </span>
                <span className="text-xs text-muted">
                  Entregado: {formatDateTime(order.updated_at)}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </main>
  );
}
