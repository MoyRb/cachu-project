'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';

const TrackingMap = dynamic(() => import('@/components/driver/TrackingMap'), { ssr: false });

type Location = { lat: number; lng: number; updated_at: string };

export default function SeguimientoPage() {
  const params = useParams();
  const orderId = Number(params.orderId);
  const router = useRouter();
  const [location, setLocation] = useState<Location | null>(null);
  const [orderStatus, setOrderStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const channelRef = useRef<ReturnType<typeof supabaseBrowser.channel> | null>(null);
  const pollRef = useRef<number | null>(null);

  const fetchTracking = useCallback(async (token: string) => {
    const res = await fetch(`/api/customer/orders/${orderId}/tracking`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401 || res.status === 403) {
      router.replace('/cliente/login');
      return;
    }
    if (res.status === 404) {
      setError('Pedido no encontrado.');
      return;
    }
    if (!res.ok) {
      setError('Error al cargar la ubicación.');
      return;
    }
    const data = await res.json();
    setOrderStatus(data.order_status ?? null);
    setLocation(data.location ?? null);
  }, [orderId, router]);

  useEffect(() => {
    supabaseBrowser.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) { router.replace('/cliente/login'); return; }
      tokenRef.current = session.access_token;

      try {
        await fetchTracking(session.access_token);
      } catch {
        setError('Error al cargar el seguimiento.');
      } finally {
        setLoading(false);
      }

      // Realtime subscription to driver_locations
      const channel = supabaseBrowser
        .channel(`tracking-${orderId}`)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'driver_locations',
          filter: `order_id=eq.${orderId}`,
        }, (payload) => {
          if (payload.eventType === 'DELETE') {
            setLocation(null);
            return;
          }
          const row = payload.new as { lat?: number; lng?: number; updated_at?: string };
          if (typeof row.lat === 'number' && typeof row.lng === 'number') {
            setLocation({ lat: row.lat, lng: row.lng, updated_at: row.updated_at ?? new Date().toISOString() });
          }
        })
        .subscribe();
      channelRef.current = channel;

      // Polling fallback every 15s
      pollRef.current = window.setInterval(async () => {
        if (tokenRef.current) {
          try { await fetchTracking(tokenRef.current); } catch { /* ignore */ }
        }
      }, 15000);
    });

    return () => {
      if (channelRef.current) supabaseBrowser.removeChannel(channelRef.current);
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [orderId, router, fetchTracking]);

  // Stop polling + clear location when ENTREGADO
  useEffect(() => {
    if (orderStatus === 'ENTREGADO') {
      if (pollRef.current) { window.clearInterval(pollRef.current); pollRef.current = null; }
      if (channelRef.current) { supabaseBrowser.removeChannel(channelRef.current); channelRef.current = null; }
      setLocation(null);
    }
  }, [orderStatus]);

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-transparent">
        <p className="text-sm text-muted">Cargando seguimiento…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-transparent px-4 py-6">
      <div className="mx-auto max-w-lg space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-ink">Seguimiento de pedido</h1>
          <Link href="/cliente" className="text-xs text-muted underline">Volver a mi cuenta</Link>
        </div>

        {orderStatus && (
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-muted">Estado:</span>
            <span className={`rounded px-2 py-0.5 text-xs font-semibold ${
              orderStatus === 'ENTREGADO' ? 'bg-green-900/30 text-green-400' :
              orderStatus === 'EN_REPARTO' ? 'bg-accent/20 text-accent' :
              'bg-yellow-900/30 text-yellow-400'
            }`}>
              {orderStatus === 'ENTREGADO' ? 'Entregado' :
               orderStatus === 'EN_REPARTO' ? 'En camino' : 'Preparando entrega'}
            </span>
          </div>
        )}

        {orderStatus === 'ENTREGADO' && (
          <div className="rounded-lg bg-green-900/30 px-4 py-3 text-sm font-semibold text-green-400">
            ¡Tu pedido fue entregado!
          </div>
        )}

        {error && (
          <p className="rounded-lg bg-red-900/30 px-3 py-2 text-sm text-red-400">{error}</p>
        )}

        {location && orderStatus !== 'ENTREGADO' ? (
          <div className="space-y-2">
            <p className="text-xs text-muted">
              Última actualización: {new Date(location.updated_at).toLocaleTimeString('es-MX', {
                timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', second: '2-digit',
              })}
            </p>
            <TrackingMap lat={location.lat} lng={location.lng} updatedAt={location.updated_at} label="Tu repartidor" />
          </div>
        ) : orderStatus !== 'ENTREGADO' && (
          <p className="rounded-lg border border-line bg-surface px-4 py-6 text-center text-sm text-muted">
            Ubicación del repartidor no disponible aún.
          </p>
        )}
      </div>
    </main>
  );
}
