'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';

type DeliveryOrder = {
  id: number;
  order_number: number;
  created_at: string;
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
  return [address.street, address.colonia, address.city]
    .filter(Boolean)
    .join(', ') || address.full || JSON.stringify(address);
}

export default function DriverOrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState<number | null>(null);

  // GPS tracking state
  const [watchIds, setWatchIds] = useState<Map<number, number>>(new Map());
  const [gpsErrors, setGpsErrors] = useState<Map<number, string>>(new Map());
  const [consentPending, setConsentPending] = useState<number | null>(null);
  const lastPostRef = useRef<Map<number, number>>(new Map());
  const tokenRef = useRef<string | null>(null);

  const fetchOrders = useCallback(async (token: string) => {
    const res = await fetch('/api/driver/orders', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        router.replace('/driver/login');
        return;
      }
      throw new Error('Error al cargar pedidos');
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
      tokenRef.current = session.access_token;
      try {
        await fetchOrders(session.access_token);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error desconocido');
      } finally {
        setLoading(false);
      }
    });
  }, [router, fetchOrders]);

  const startTracking = (orderId: number) => {
    if (!navigator.geolocation) {
      setGpsErrors(m => new Map(m).set(orderId, 'GPS no disponible en este dispositivo'));
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        const last = lastPostRef.current.get(orderId) ?? 0;
        if (now - last < 8000) return; // throttle to 8s
        lastPostRef.current.set(orderId, now);
        if (!tokenRef.current) return;
        void fetch('/api/driver/locations', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokenRef.current}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ order_id: orderId, lat: pos.coords.latitude, lng: pos.coords.longitude }),
        });
      },
      () => {
        setGpsErrors(m => new Map(m).set(orderId, 'GPS no disponible'));
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
    setWatchIds(m => new Map(m).set(orderId, id));
  };

  const stopTracking = (orderId: number) => {
    const id = watchIds.get(orderId);
    if (id !== undefined) {
      navigator.geolocation.clearWatch(id);
      setWatchIds(m => { const n = new Map(m); n.delete(orderId); return n; });
    }
  };

  const updateStatus = async (orderId: number, status: string) => {
    const { data: { session } } = await supabaseBrowser.auth.getSession();
    if (!session) { router.replace('/driver/login'); return; }

    setUpdating(orderId);
    try {
      const res = await fetch(`/api/driver/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const { error: msg } = await res.json();
        throw new Error(msg ?? 'Error al actualizar');
      }
      if (status === 'ENTREGADO') {
        stopTracking(orderId);
      } else if (status === 'EN_REPARTO') {
        setConsentPending(orderId);
      }
      await fetchOrders(session.access_token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar');
    } finally {
      setUpdating(null);
    }
  };

  const handleLogout = async () => {
    watchIds.forEach((id) => navigator.geolocation.clearWatch(id));
    await supabaseBrowser.auth.signOut();
    router.replace('/driver/login');
  };

  // Unmount cleanup
  useEffect(() => {
    return () => {
      watchIds.forEach((id) => navigator.geolocation.clearWatch(id));
    };
  }, [watchIds]);

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-transparent">
        <p className="text-muted text-sm">Cargando pedidos…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-transparent px-4 py-6">
      <div className="mx-auto max-w-lg space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-ink">Pedidos a entregar</h1>
          <div className="flex items-center gap-3">
            <Link href="/driver/history" className="text-xs text-muted underline">
              Historial
            </Link>
            <button
              onClick={handleLogout}
              className="text-xs text-muted underline"
            >
              Salir
            </button>
          </div>
        </div>

        {error && (
          <p className="rounded-lg bg-red-900/30 px-3 py-2 text-sm text-red-400">{error}</p>
        )}

        {consentPending !== null && (
          <div className="rounded-lg border border-accent bg-accent/10 px-4 py-3 space-y-3">
            <p className="text-sm font-semibold text-ink">
              ¿Compartir tu ubicación para que el cliente pueda seguirte?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="flex-1 rounded-lg bg-accent px-3 py-2 text-sm font-bold text-white"
                onClick={() => { startTracking(consentPending); setConsentPending(null); }}
              >
                Sí, compartir
              </button>
              <button
                type="button"
                className="flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold text-ink"
                onClick={() => setConsentPending(null)}
              >
                No por ahora
              </button>
            </div>
          </div>
        )}

        {orders.length === 0 ? (
          <p className="rounded-lg border border-line bg-surface px-4 py-6 text-center text-sm text-muted">
            No hay pedidos de entrega pendientes.
          </p>
        ) : (
          orders.map((order) => (
            <div
              key={order.id}
              className="rounded-lg border border-line bg-surface p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-ink">#{order.order_number}</span>
                  <span className="rounded px-2 py-0.5 text-xs font-semibold bg-green-900/30 text-green-400">
                    Asignado a ti
                  </span>
                </div>
                <span className={`rounded px-2 py-0.5 text-xs font-semibold ${
                  order.status === 'EN_REPARTO'
                    ? 'bg-accent/20 text-accent'
                    : 'bg-yellow-900/30 text-yellow-400'
                }`}>
                  {order.status === 'EN_REPARTO' ? 'En reparto' : 'Listo para entregar'}
                </span>
              </div>

              {order.customer_name && (
                <p className="text-sm text-ink">{order.customer_name}</p>
              )}
              {order.customer_phone && (
                <a
                  href={`tel:${order.customer_phone}`}
                  className="block text-sm text-accent underline"
                >
                  {order.customer_phone}
                </a>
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
                  {order.payment_status === 'PAID' || order.payment_status === 'APROBADO'
                    ? 'Pagado'
                    : 'Pago pendiente'}
                </span>
              </div>

              <div className="flex gap-2 pt-1 flex-wrap">
                {/* GPS indicators */}
                {watchIds.has(order.id) && (
                  <span className="rounded px-2 py-0.5 text-xs font-semibold bg-green-900/30 text-green-400">
                    Compartiendo ubicación
                  </span>
                )}
                {gpsErrors.has(order.id) && (
                  <span className="rounded px-2 py-0.5 text-xs font-semibold bg-red-900/30 text-red-400">
                    {gpsErrors.get(order.id)}
                  </span>
                )}
                {/* Resume button for EN_REPARTO orders not yet tracking */}
                {order.status === 'EN_REPARTO' && !watchIds.has(order.id) && !gpsErrors.has(order.id) && (
                  <button
                    type="button"
                    onClick={() => startTracking(order.id)}
                    className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold text-ink"
                  >
                    Reanudar seguimiento
                  </button>
                )}
                {order.address_json && formatAddress(order.address_json) !== 'Sin dirección' && (
                  <a
                    href={`https://maps.google.com/maps?q=${encodeURIComponent(formatAddress(order.address_json))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold text-accent"
                  >
                    Ver en Maps
                  </a>
                )}
                {order.status === 'LISTO_PARA_ENTREGAR' && (
                  <button
                    onClick={() => updateStatus(order.id, 'EN_REPARTO')}
                    disabled={updating === order.id}
                    className="flex-1 rounded-lg bg-accent px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {updating === order.id ? 'Actualizando…' : 'Iniciar reparto'}
                  </button>
                )}
                {order.status === 'EN_REPARTO' && (
                  <button
                    onClick={() => updateStatus(order.id, 'ENTREGADO')}
                    disabled={updating === order.id}
                    className="flex-1 rounded-lg bg-green-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {updating === order.id ? 'Actualizando…' : 'Marcar entregado'}
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </main>
  );
}
