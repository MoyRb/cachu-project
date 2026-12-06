export type TicketOrderType = 'DINEIN' | 'TAKEOUT' | 'DELIVERY';

export interface TicketItem {
  name_snapshot: string;
  qty: number;
  station: 'PLANCHA' | 'FREIDORA' | string;
  price_cents_snapshot?: number | null;
  notes?: string | null;
}

interface AddressJson {
  street?: string | null;
  neighborhood?: string | null;
  references?: string | null;
}

function isAddressJson(value: unknown): value is AddressJson {
  return typeof value === 'object' && value !== null;
}

export interface TicketOrder {
  order_number: number;
  type: TicketOrderType;
  status: string;
  created_at?: string | null;
  items: TicketItem[];
  notes?: string | null;
  delivery_fee_cents?: number | null;
  total_cents?: number | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  address_json?: unknown | null;
}

const typeLabels: Record<TicketOrderType, string> = {
  DINEIN: 'Comer aquí',
  TAKEOUT: 'Para llevar',
  DELIVERY: 'Delivery'
};

const formatCurrency = (valueCents: number) =>
  new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 0
  }).format(valueCents / 100);

export function buildTicketText(order: TicketOrder): string {
  const subtotal = order.items.reduce(
    (sum, item) => sum + (item.price_cents_snapshot ?? 0) * item.qty,
    0
  );
  const deliveryFee = order.delivery_fee_cents ?? 0;
  const total = order.total_cents ?? subtotal + deliveryFee;

  const lines: string[] = [
    'Ticket de pedido',
    `Pedido #${String(order.order_number).padStart(3, '0')}`,
    `Tipo: ${typeLabels[order.type]}`,
    `Estado: ${order.status}`,
    `Creado: ${order.created_at ? new Date(order.created_at).toLocaleString('es-CL') : '--'}`,
  ];

  if (order.type === 'DELIVERY') {
    const addr = isAddressJson(order.address_json) ? order.address_json : null;
    lines.push('');
    lines.push('Datos de entrega');
    if (order.customer_name?.trim()) {
      lines.push(`Nombre: ${order.customer_name.trim()}`);
    }
    if (order.customer_phone?.trim()) {
      lines.push(`Teléfono: ${order.customer_phone.trim()}`);
    }
    const street = addr?.street?.trim();
    const neighborhood = addr?.neighborhood?.trim();
    if (street && neighborhood) {
      lines.push(`Dirección: ${street}, Col. ${neighborhood}`);
    } else if (street) {
      lines.push(`Dirección: ${street}`);
    } else if (neighborhood) {
      lines.push(`Colonia: ${neighborhood}`);
    }
    if (addr?.references?.trim()) {
      lines.push(`Referencias: ${addr.references.trim()}`);
    }
  } else if (order.type === 'TAKEOUT') {
    const hasName = Boolean(order.customer_name?.trim());
    const hasPhone = Boolean(order.customer_phone?.trim());
    if (hasName || hasPhone) {
      lines.push('');
      if (hasName) lines.push(`Cliente: ${order.customer_name!.trim()}`);
      if (hasPhone) lines.push(`Teléfono: ${order.customer_phone!.trim()}`);
    }
  }

  lines.push('');
  lines.push('Items');

  for (const item of order.items) {
    lines.push(`- ${item.name_snapshot}`);
    lines.push(`  ${item.station} · x${item.qty} · ${formatCurrency((item.price_cents_snapshot ?? 0) * item.qty)}`);
    if (item.notes) {
      lines.push(`  Nota: ${item.notes}`);
    }
  }

  lines.push('');
  lines.push(`Subtotal: ${formatCurrency(subtotal)}`);
  if (deliveryFee > 0) {
    lines.push(`Envío: ${formatCurrency(deliveryFee)}`);
  }
  lines.push(`Total: ${formatCurrency(total)}`);

  if (order.notes) {
    lines.push('');
    lines.push('Notas del pedido');
    lines.push(order.notes);
  }

  return `${lines.join('\n')}\n`;
}
