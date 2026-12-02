"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { AwaitingPaymentBanner } from "@/components/kitchen/AwaitingPaymentBanner";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { TopBar } from "@/components/ui/TopBar";
import { useStaffSession } from "@/hooks/useStaffSession";
import { useAwaitingPaymentCount } from "@/hooks/useAwaitingPaymentCount";
import {
  formatElapsed,
  formatItemStatus,
  formatOrderStatus,
  formatOrderType,
} from "@/lib/kitchen/format";
import { kitchenFetch } from "@/lib/kitchen/fetch";
import type { KitchenRole, Order, OrderStatus } from "@/lib/kitchen/types";
import { useRealtimeKitchen } from "@/lib/useRealtimeKitchen";
import { printRawBT } from "@/lib/printing/rawbt";
import { cn } from "@/lib/utils";

const STATUS_PRIORITY: Record<OrderStatus, number> = {
  LISTO_PARA_EMPACAR: 0,
  EMPACANDO: 1,
  LISTO_PARA_ENTREGAR: 2,
  EN_REPARTO: 3,
  RECIBIDO: 4,
  EN_PROCESO: 5,
  ENTREGADO: 6,
};
const VISIBLE_STATUSES: OrderStatus[] = [
  "LISTO_PARA_EMPACAR",
  "EMPACANDO",
  "LISTO_PARA_ENTREGAR",
  "EN_REPARTO",
];
const formatLastUpdated = (date: Date) =>
  `Última actualización: ${date.toLocaleTimeString("es-CL", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })}`;
const getSortedOrders = (orders: Order[]) => {
  return orders
    .filter((order) => VISIBLE_STATUSES.includes(order.status))
    .slice()
    .sort((left, right) => {
      const priority =
        (STATUS_PRIORITY[left.status] ?? 99) -
        (STATUS_PRIORITY[right.status] ?? 99);
      if (priority !== 0) {
        return priority;
      }
      return (
        new Date(left.created_at).getTime() -
        new Date(right.created_at).getTime()
      );
    });
};
const compareItemIds = (
  left: { id: Order["items"][number]["id"] },
  right: { id: Order["items"][number]["id"] },
) => String(left.id).localeCompare(String(right.id), "es", { numeric: true });
const resolveRequestError = (data: unknown, err: unknown) =>
  typeof (data as { error?: unknown })?.error === "string"
    ? (data as { error: string }).error
    : err instanceof Error
      ? err.message
      : String(err);
const getOrdersSignature = (orders: Order[]) =>
  JSON.stringify(
    getSortedOrders(orders).map((order) => ({
      id: order.id,
      status: order.status,
      updated_at: order.updated_at,
      items: order.items
        .map((item) => ({
          id: item.id,
          status: item.status,
          updated_at: item.updated_at,
        }))
        .sort(compareItemIds),
    })),
  );

type OrderAction = { label: string; nextStatus: OrderStatus };

const getOrderActions = (order: Order): OrderAction[] => {
  switch (order.status) {
    case "LISTO_PARA_EMPACAR":
      return [{ label: "Iniciar empaquetado", nextStatus: "EMPACANDO" }];
    case "EMPACANDO":
      return [
        {
          label: "Listo para entregar",
          nextStatus: "LISTO_PARA_ENTREGAR",
        },
      ];
    case "LISTO_PARA_ENTREGAR":
      if (order.type === "DELIVERY") {
        return [{ label: "Enviar a reparto", nextStatus: "EN_REPARTO" }];
      }
      return [{ label: "Entregado", nextStatus: "ENTREGADO" }];
    case "EN_REPARTO":
      return [{ label: "Entregado", nextStatus: "ENTREGADO" }];
    default:
      return [];
  }
};

export default function EmpaquetadoPage() {
  const router = useRouter();
  const { role, accessToken, isLoading, isAuthenticated, signOut } =
    useStaffSession();
  const [actionError, setActionError] = useState<string | null>(null);
  const { awaitingPaymentCount } = useAwaitingPaymentCount({
    role: (role ?? "EMPAQUETADO") as KitchenRole,
    accessToken: accessToken ?? "",
    enabled: !isLoading && isAuthenticated,
  });
  const [actionOrderId, setActionOrderId] = useState<number | null>(null);
  const [printingOrderId, setPrintingOrderId] = useState<number | null>(null);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/staff/login");
    }
  }, [isAuthenticated, isLoading, router]);

  const loader = async ({
    role: _currentRole,
    accessToken: currentAccessToken,
    signal,
  }: {
    role: KitchenRole;
    accessToken: string;
    signal: AbortSignal;
  }) => {
    const response = await kitchenFetch(
      "/api/orders",
      { signal },
      { accessToken: currentAccessToken },
    );
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(
        resolveRequestError(payload, new Error("No se pudieron cargar los pedidos.")),
      );
    }
    return payload?.orders ?? [];
  };

  const {
    data,
    isRefreshing,
    error,
    refreshNow,
    lastChangedAt,
    realtimeStatus,
  } = useRealtimeKitchen<Order[]>({
    role: (role ?? "EMPAQUETADO") as KitchenRole,
    accessToken: accessToken ?? "",
    enabled: !isLoading && isAuthenticated,
    fetcher: loader,
    signature: getOrdersSignature,
  });

  const orders = useMemo(() => {
    return getSortedOrders(data ?? []);
  }, [data]);


  const getTicketText = async (order: Order) => {
    if (order.ticket_text && order.ticket_text.trim().length > 0) {
      return order.ticket_text;
    }

    const response = await kitchenFetch(
      `/api/orders/${order.id}/ticket`,
      undefined,
      { accessToken: accessToken! },
    );
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(resolveRequestError(payload, new Error("No se pudo cargar el ticket.")));
    }

    const ticketText = String(payload?.ticket_text ?? "");
    if (!ticketText.trim()) {
      throw new Error("El ticket está vacío.");
    }

    return ticketText;
  };

  const markPackagingPrinted = async (orderId: number) => {
    const response = await kitchenFetch(
      `/api/orders/${orderId}/printed`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "packaging" }),
      },
      { accessToken: accessToken! },
    );

    if (!response.ok) {
      const payload = await response.json();
      throw new Error(resolveRequestError(payload, new Error("No se pudo registrar la impresión.")));
    }
  };

  const printPackagingTicket = async (order: Order) => {
    setPrintingOrderId(order.id);
    setActionError(null);
    try {
      const ticketText = await getTicketText(order);
      await printRawBT(ticketText);
      await markPackagingPrinted(order.id);
      await refreshNow();
    } catch (error) {
      setActionError(resolveRequestError(null, error));
    } finally {
      setPrintingOrderId(null);
    }
  };

  const handleStatusChange = async (orderId: number, status: OrderStatus) => {
    setActionError(null);
    setActionOrderId(orderId);
    try {
      const response = await kitchenFetch(
        `/api/orders/${orderId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        },
        { accessToken: accessToken! },
      );
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(
          resolveRequestError(payload, new Error("No se pudo actualizar el pedido.")),
        );
      }

      const updatedOrder = payload?.order as Order | undefined;
      if (
        status === "LISTO_PARA_ENTREGAR" &&
        updatedOrder &&
        !updatedOrder.printed_packaging_at
      ) {
        await printPackagingTicket(updatedOrder);
      } else {
        await refreshNow();
      }
    } catch (updateError) {
      setActionError(resolveRequestError(null, updateError));
    } finally {
      setActionOrderId(null);
    }
  };

  const handleChangeRole = async () => {
    await signOut();
    router.push("/staff/login");
  };

  if (isLoading) {
    return <main className="flex min-h-screen items-center justify-center"><p className="text-muted">Cargando...</p></main>;
  }

  if (!isAuthenticated) {
    return null;
  }

  const isEmpty = orders.length === 0;
  const emptyTitle = error
    ? "Sin conexión"
    : "Sin pedidos para empaquetar";
  const emptySubtitle = error
    ? error
    : "Cuando plancha y freidora terminen, aparecerán aquí.";

  return (
    <main className="min-h-screen bg-transparent px-6 py-8">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <TopBar className="gap-6">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-muted">
              Cocina · Empaquetado
            </p>
            <h1 className="text-3xl font-bold text-ink">
              Empaquetado y despacho
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <span className="rounded-full border border-border bg-surface-2 px-4 py-2 text-sm font-semibold text-ink">
              Rol: {role}
            </span>
            <Button size="lg" variant="secondary" onClick={handleChangeRole}>
              Cambiar rol
            </Button>
            <Button size="lg" variant="secondary" onClick={refreshNow}>
              Actualizar
            </Button>
            <div className="flex min-w-[200px] items-center justify-end gap-2 text-xs font-semibold text-muted">
              <span
                className={cn(
                  "transition-opacity",
                  isRefreshing ? "opacity-100" : "opacity-0",
                )}
                aria-live="polite"
              >
                Sincronizando...
              </span>
              <span className="rounded-full border border-border bg-surface-2 px-3 py-1 text-[11px] font-semibold text-muted">
                {realtimeStatus === "connected" ? "En vivo" : "Sin conexión"}
              </span>
            </div>
          </div>
        </TopBar>

        {awaitingPaymentCount > 0 ? (
          <AwaitingPaymentBanner count={awaitingPaymentCount} />
        ) : null}

        <section className="space-y-6">
          {isEmpty ? (
            <div className="flex min-h-[60vh] items-center justify-center">
              <EmptyState
                title={emptyTitle}
                subtitle={emptySubtitle}
                hint="Actualiza en vivo con Supabase Realtime."
                lastUpdated={
                  lastChangedAt
                    ? formatLastUpdated(lastChangedAt)
                    : "Última actualización: --"
                }
                onRefresh={refreshNow}
                icon="📦"
              />
            </div>
          ) : (
            <>
              {error ? (
                <Card className="border-2 border-border bg-surface-2">
                  <CardTitle>Sin conexión</CardTitle>
                  <CardDescription className="mt-2 text-base">
                    {error}
                  </CardDescription>
                </Card>
              ) : null}
              {actionError ? (
                <Card className="border-2 border-border bg-surface-2">
                  <CardTitle>No se pudo actualizar</CardTitle>
                  <CardDescription className="mt-2 text-base">
                    {actionError}
                  </CardDescription>
                </Card>
              ) : null}

              {orders.map((order) => {
                const actions = getOrderActions(order);
                const highlight = order.status === "LISTO_PARA_EMPACAR";
                return (
                  <Card
                    key={order.id}
                    className={cn(
                      "border-2",
                      highlight ? "border-cta/80" : "border-border",
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                          Pedido
                        </p>
                        <p className="text-4xl font-bold text-ink">
                          #{order.order_number}
                        </p>
                        <p className="mt-2 text-base font-semibold text-muted">
                          {formatOrderType(order.type)} ·{" "}
                          {formatOrderStatus(order.status)}
                        </p>
                      </div>
                      <div className="text-right text-base font-semibold text-muted">
                        <p>{formatElapsed(order.created_at)}</p>
                        <p>{order.items.length} productos</p>
                      </div>
                    </div>

                    <div className="mt-6 space-y-3">
                      {order.items.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-border bg-surface-2 p-3 text-base font-semibold text-ink"
                        >
                          <div>
                            <p className="text-lg font-semibold text-ink">
                              {item.name_snapshot}
                            </p>
                            <p className="text-sm text-muted">
                              {formatItemStatus(item.status)} · {item.station} ·
                              x{item.qty}
                            </p>
                            {item.notes ? (
                              <p className="mt-1 text-sm text-muted">
                                {item.notes}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                      {actions.map((action) => (
                        <Button
                          key={action.nextStatus}
                          size="xl"
                          onClick={() =>
                            handleStatusChange(order.id, action.nextStatus)
                          }
                          disabled={actionOrderId === order.id}
                        >
                          {action.label}
                        </Button>
                      ))}
                      <Button
                        size="lg"
                        variant="secondary"
                        onClick={() => void printPackagingTicket(order)}
                        disabled={printingOrderId === order.id}
                      >
                        {printingOrderId === order.id
                          ? "Imprimiendo..."
                          : order.printed_packaging_at
                            ? "Reimprimir"
                            : "Imprimir ticket"}
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
