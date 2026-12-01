'use client';

import { useEffect, useState } from 'react';
import { Modal, ModalPanel } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';

type Driver = {
  id: string;
  email: string;
};

type Props = {
  orderId: number;
  currentDriverId: string | null;
  onClose: () => void;
  onAssigned: (info: { driverId: string | null; email: string | null }) => void;
  token: string;
};

export function AssignDriverModal({ orderId, currentDriverId, onClose, onAssigned, token }: Props) {
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [selectedDriverId, setSelectedDriverId] = useState<string>(currentDriverId ?? '');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchDrivers() {
      try {
        const res = await fetch('/api/staff/drivers', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(
            typeof data?.error === 'string' ? data.error : 'No se pudieron cargar los repartidores.'
          );
        }
        const { drivers: list } = await res.json();
        setDrivers(list ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al cargar repartidores.');
      } finally {
        setLoading(false);
      }
    }

    void fetchDrivers();
  }, [token]);

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const body = {
        driver_id: selectedDriverId === '' ? null : selectedDriverId,
      };
      const res = await fetch(`/api/orders/${orderId}/assign-driver`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          typeof data?.error === 'string' ? data.error : 'No se pudo asignar el repartidor.'
        );
      }
      const selectedEmail = drivers.find((d) => d.id === selectedDriverId)?.email ?? null;
      onAssigned({
        driverId: selectedDriverId === '' ? null : selectedDriverId,
        email: selectedEmail,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al asignar repartidor.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <ModalPanel>
        <h2 className="mb-4 text-lg font-bold text-ink">Asignar repartidor</h2>

        {loading ? (
          <p className="text-sm text-muted">Cargando repartidores…</p>
        ) : (
          <>
            <label className="block text-sm font-semibold text-muted mb-2">
              Repartidor
            </label>
            <select
              className="w-full h-11 rounded-xl border border-border bg-surface px-3 text-sm font-semibold text-ink mb-4"
              value={selectedDriverId}
              onChange={(e) => setSelectedDriverId(e.target.value)}
              disabled={submitting}
            >
              <option value="">Sin repartidor</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.email}
                </option>
              ))}
            </select>
          </>
        )}

        {error && (
          <p className="mb-3 rounded-lg bg-red-900/30 px-3 py-2 text-sm text-red-400">{error}</p>
        )}

        <div className="flex justify-end gap-3">
          <Button size="md" variant="secondary" type="button" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            size="md"
            type="button"
            onClick={() => void handleSubmit()}
            disabled={loading || submitting}
          >
            {submitting ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      </ModalPanel>
    </Modal>
  );
}
