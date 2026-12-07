import { NextRequest, NextResponse } from 'next/server';
import { buildTicketText } from '@/lib/printing/ticket';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getStaffContext, ensureStaffRole, StaffAuthError, StaffRole } from '@/lib/staff-auth';

const ORDER_STATUSES = [
  'RECIBIDO',
  'EN_PROCESO',
  'LISTO_PARA_EMPACAR',
  'EMPACANDO',
  'LISTO_PARA_ENTREGAR',
  'EN_REPARTO',
  'ENTREGADO'
] as const;
const ORDER_TYPES = ['DINEIN', 'TAKEOUT', 'DELIVERY'] as const;
const PAYMENT_STATUSES = ['AWAITING_PAYMENT', 'PAID', 'CANCELLED'] as const;
const ITEM_STATIONS = ['PLANCHA', 'FREIDORA'] as const;
const ITEM_STATUSES = ['EN_COLA', 'PENDIENTE', 'EN_PREPARACION', 'LISTO'] as const;

// SERVER_CUSTOMIZATION_RULES kept as fallback for products that pre-date migration 20270200000002.
const SERVER_CUSTOMIZATION_RULES: Record<string, number> = {
  'Torta Sencilla': 1,
  'Torta Combinada': 2,
  'Torta con 3 ingredientes': 3,
  'Torta con 4 ingredientes': 4,
};

type ItemStatus = (typeof ITEM_STATUSES)[number];

interface OrderItemInput {
  product_id?: number | string | { id?: number | null } | null;
  name_snapshot?: unknown;
  name?: unknown;
  price_cents_snapshot?: unknown;
  price_cents?: unknown;
  qty?: unknown;
  station?: unknown;
  notes?: unknown;
  group_id?: unknown;
  status?: ItemStatus | null;
}

interface RpcOrderItemInput {
  product_id: number | null;
  name_snapshot: string;
  price_cents_snapshot: number;
  qty: number;
  station: string;
  notes: string | null;
  group_id: unknown;
  status?: ItemStatus | null;
}

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function toJsonSafe(value: unknown): unknown {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => toJsonSafe(item));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, val]) => [key, toJsonSafe(val)])
    );
  }
  return value;
}

async function fetchOrders(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  role: StaffRole,
  station: string | null,
  filters: {
    status?: string | null;
    type?: string | null;
    date?: string | null;
    paymentStatus?: string | null;
  }
) {
  let query = supabase.from('orders').select('*').order('created_at', { ascending: false });
  if (filters.status) {
    query = query.eq('status', filters.status);
  }
  if (filters.type) {
    query = query.eq('type', filters.type);
  }
  if (filters.date) {
    query = query.eq('order_date', filters.date);
  }
  if (filters.paymentStatus) {
    query = query.eq('payment_status', filters.paymentStatus);
  }

  const { data: orders, error } = await query;
  if (error) {
    throw new Error(error.message);
  }

  if (!orders || orders.length === 0) {
    return [];
  }

  const scopedOrders =
    role === 'PLANCHA' || role === 'FREIDORA'
      ? orders.filter((order) => order.status !== 'ENTREGADO')
      : orders;

  if (scopedOrders.length === 0) {
    return [];
  }

  const orderIds = scopedOrders.map((order) => order.id);
  let itemsQuery = supabase
    .from('order_items')
    .select(
      'id, order_id, product_id, station, status, qty, name_snapshot, price_cents_snapshot, notes, group_id, created_at, updated_at'
    )
    .in('order_id', orderIds);
  if (station) {
    itemsQuery = itemsQuery.eq('station', station);
  }
  const { data: items, error: itemsError } = await itemsQuery;
  if (itemsError) {
    throw new Error(itemsError.message);
  }

  const normalizedItems = (items ?? []).map((item) => ({
    ...item,
    order_item_id: item.id
  }));

  const itemsByOrder = new Map<number, unknown[]>();
  for (const item of normalizedItems) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  const filteredOrders =
    role === 'PLANCHA' || role === 'FREIDORA'
      ? scopedOrders.filter((order) => (itemsByOrder.get(order.id) ?? []).length > 0)
      : scopedOrders;

  return filteredOrders.map((order) => ({
    ...order,
    items: itemsByOrder.get(order.id) ?? []
  }));
}

export async function GET(request: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    const auth = await getStaffContext(request);
    ensureStaffRole(auth.role, ['ADMIN', 'PLANCHA', 'FREIDORA', 'EMPAQUETADO', 'CAJA']);

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const type = searchParams.get('type');
    const date = searchParams.get('date');
    const paymentStatus = searchParams.get('payment_status');

    if (status && !ORDER_STATUSES.includes(status as typeof ORDER_STATUSES[number])) {
      return jsonError('Invalid status filter');
    }
    if (type && !ORDER_TYPES.includes(type as typeof ORDER_TYPES[number])) {
      return jsonError('Invalid type filter');
    }
    if (
      paymentStatus &&
      !PAYMENT_STATUSES.includes(paymentStatus as typeof PAYMENT_STATUSES[number])
    ) {
      return jsonError('Invalid payment status filter');
    }

    const station =
      auth.role === 'PLANCHA' ? 'PLANCHA' : auth.role === 'FREIDORA' ? 'FREIDORA' : null;
    const orders = await fetchOrders(supabase, auth.role, station, {
      status,
      type,
      date,
      paymentStatus,
    });

    return NextResponse.json(toJsonSafe({ orders }));
  } catch (error) {
    if (error instanceof StaffAuthError) {
      return jsonError(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : 'Unauthorized';
    const status = message.startsWith('Server misconfigured') ? 500 : 401;
    return jsonError(message, status);
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    const payload = (await request.json()) as {
      type?: string;
      customer_name?: string | null;
      customer_phone?: string | null;
      address_json?: unknown;
      notes?: string | null;
      items?: OrderItemInput[];
      delivery_fee_cents?: number;
    };
    const { type, customer_name, customer_phone, address_json, notes, items, delivery_fee_cents } =
      payload ?? {};

    if (typeof type !== 'string' || !ORDER_TYPES.includes(type as (typeof ORDER_TYPES)[number])) {
      return jsonError('Invalid order type');
    }

    const authorizationHeader = request.headers.get('authorization') ?? '';
    const bearerToken = authorizationHeader.startsWith('Bearer ')
      ? authorizationHeader.slice(7).trim()
      : '';

    // Tres modos excluyentes:
    // STAFF    → Bearer JWT válido con registro en staff_roles
    // CUSTOMER → Bearer token válido de Supabase Auth (sin registro en staff_roles)
    // KIOSK    → sin Authorization header
    // NOTE: x-role / x-user-id headers are IGNORED — legacy fake auth removed.
    let isStaffRequest = false;
    let isCustomerRequest = false;
    const isKioskRequest = !bearerToken;

    // STAFF: try Bearer JWT against staff_roles
    let auth: { role: StaffRole } | null = null;
    if (bearerToken) {
      try {
        auth = await getStaffContext(request);
        isStaffRequest = true;
      } catch (staffErr) {
        if (staffErr instanceof StaffAuthError && staffErr.statusCode === 401) {
          // Invalid/expired token — not staff, not customer
          return jsonError('Unauthorized', 401);
        }
        // 403 means authenticated user but no staff record → treat as CUSTOMER
        isCustomerRequest = true;
      }
    }

    if (process.env.NODE_ENV === 'development') {
      const mode = isStaffRequest ? 'STAFF' : isCustomerRequest ? 'CUSTOMER' : 'KIOSK';
      console.log('[orders] mode:', mode);
    }

    if (isStaffRequest && auth) {
      if (type === 'DELIVERY') {
        ensureStaffRole(auth.role, ['ADMIN']);
      }
    }

    // CUSTOMER: validar token, solo TAKEOUT o DELIVERY
    let customerId: string | null = null;
    if (isCustomerRequest) {
      const { data: { user }, error: tokenError } = await supabase.auth.getUser(bearerToken);
      if (tokenError || !user) {
        return jsonError('No autorizado.', 401);
      }
      if (!['TAKEOUT', 'DELIVERY'].includes(type)) {
        return jsonError('Tipo de pedido no válido para clientes.', 400);
      }
      customerId = user.id;
    }

    // KIOSK: solo DINEIN o TAKEOUT, sin DELIVERY
    if (isKioskRequest) {
      if (type === 'DELIVERY') {
        return jsonError('Delivery orders require admin role', 401);
      }
      if (!['DINEIN', 'TAKEOUT'].includes(type)) {
        return jsonError('Invalid order type for kiosk', 401);
      }
    }

    if (!Array.isArray(items) || items.length === 0) {
      return jsonError('Items are required');
    }

    const rpcItems: RpcOrderItemInput[] = items.map((item) => {
      let productId: number | null = null;
      if (typeof item.product_id === 'number' && Number.isInteger(item.product_id)) {
        productId = item.product_id;
      } else if (
        item.product_id &&
        typeof item.product_id === 'object' &&
        typeof item.product_id.id === 'number' &&
        Number.isInteger(item.product_id.id)
      ) {
        productId = item.product_id.id;
      } else if (typeof item.product_id === 'string') {
        const trimmed = item.product_id.trim();
        const parsed = trimmed === '' ? NaN : Number(trimmed);
        if (Number.isInteger(parsed)) {
          productId = parsed;
        }
      }

      return {
        product_id: productId,
        name_snapshot: String(item.name_snapshot ?? item.name ?? '').trim(),
        price_cents_snapshot: Number(item.price_cents_snapshot ?? item.price_cents),
        qty: Number(item.qty ?? 1),
        station: String(item.station ?? '').trim(),
        notes: typeof item.notes === 'string' ? item.notes : null,
        group_id: item.group_id ?? null
      };
    });

    // CUSTOMER / KIOSK REQUESTS: override name/price/station with server-authoritative DB values.
    // The browser must never be trusted to set the price of a product.
    type DbProduct = { id: number; name: string; price_cents: number; station: string; is_available: boolean; is_archived: boolean; customization_config: unknown };
    let customerProductMap: Map<number, DbProduct> | null = null;
    let kioskProductMap: Map<number, DbProduct> | null = null;

    if (isCustomerRequest) {
      const productIds = rpcItems
        .map((item) => item.product_id)
        .filter((id): id is number => id !== null);

      if (productIds.length !== rpcItems.length) {
        return jsonError('Todos los productos deben tener un ID válido.');
      }

      const { data: dbProducts, error: productsError } = await supabase
        .from('products')
        .select('id, name, price_cents, station, is_available, is_archived, customization_config')
        .in('id', productIds);

      if (productsError) {
        throw new Error(productsError.message);
      }

      customerProductMap = new Map<number, DbProduct>(
        (dbProducts ?? []).map((p) => [p.id as number, p as unknown as DbProduct])
      );

      for (const item of rpcItems) {
        if (item.product_id === null) {
          return jsonError('Todos los productos deben tener un ID válido.');
        }
        const dbProduct = customerProductMap!.get(item.product_id);
        if (!dbProduct) {
          return jsonError(`Producto no encontrado: ${String(item.product_id)}`);
        }
        if (!dbProduct.is_available || dbProduct.is_archived) {
          return jsonError(`El producto "${dbProduct.name}" no está disponible.`);
        }
        // 409 if the cart has a stale price
        if (item.price_cents_snapshot !== dbProduct.price_cents) {
          return NextResponse.json(
            {
              error: 'catalog_changed',
              changed: [{
                product_id: item.product_id,
                name: dbProduct.name,
                old_price: item.price_cents_snapshot,
                new_price: dbProduct.price_cents,
              }],
            },
            { status: 409 }
          );
        }
        // Override with server-authoritative values — browser cannot set the price.
        item.name_snapshot = dbProduct.name;
        item.price_cents_snapshot = dbProduct.price_cents;
        item.station = dbProduct.station;
      }
    }

    if (isKioskRequest) {
      const productIds = rpcItems
        .map((item) => item.product_id)
        .filter((id): id is number => id !== null);

      if (productIds.length !== rpcItems.length) {
        return jsonError('Todos los productos deben tener un ID válido.');
      }

      const { data: dbProducts, error: productsError } = await supabase
        .from('products')
        .select('id, name, price_cents, station, is_available, is_archived, customization_config')
        .in('id', productIds);

      if (productsError) {
        throw new Error(productsError.message);
      }

      kioskProductMap = new Map<number, DbProduct>(
        (dbProducts ?? []).map((p) => [p.id as number, p as unknown as DbProduct])
      );

      for (const item of rpcItems) {
        if (item.product_id === null) {
          return jsonError('Todos los productos deben tener un ID válido.');
        }
        const dbProduct = kioskProductMap!.get(item.product_id);
        if (!dbProduct) {
          return jsonError(`Producto no encontrado: ${String(item.product_id)}`);
        }
        if (!dbProduct.is_available || dbProduct.is_archived) {
          return jsonError(`El producto "${dbProduct.name}" no está disponible.`);
        }
        // 409 if the kiosk is showing stale prices
        if (item.price_cents_snapshot !== dbProduct.price_cents) {
          return NextResponse.json(
            {
              error: 'catalog_changed',
              changed: [{
                product_id: item.product_id,
                name: dbProduct.name,
                old_price: item.price_cents_snapshot,
                new_price: dbProduct.price_cents,
              }],
            },
            { status: 409 }
          );
        }
        // Override with server-authoritative values.
        item.name_snapshot = dbProduct.name;
        item.price_cents_snapshot = dbProduct.price_cents;
        item.station = dbProduct.station;
      }
    }

    for (const item of rpcItems) {
      if (!item.name_snapshot) {
        return jsonError('Item name is required');
      }
      if (!Number.isInteger(item.price_cents_snapshot) || item.price_cents_snapshot < 0) {
        return jsonError('Invalid item price');
      }
      if (!Number.isInteger(item.qty) || item.qty <= 0) {
        return jsonError('Invalid item qty');
      }
      if (!ITEM_STATIONS.includes(item.station as (typeof ITEM_STATIONS)[number])) {
        return jsonError('Invalid item station');
      }
      if (item.status && !ITEM_STATUSES.includes(item.status)) {
        return jsonError('Invalid item status');
      }
    }

    // Validate ingredient counts for CUSTOMER and KIOSK requests (not STAFF — caja uses free-form notes).
    if (!isStaffRequest) {
      // For CUSTOMER requests, dbProducts was already fetched above; build map from it.
      // For KIOSK we fetch now.
      let customizationProductMap: Map<number, unknown> | null = null;
      if (isCustomerRequest && customerProductMap) {
        customizationProductMap = new Map(
          Array.from(customerProductMap.entries()).map(([id, p]) => [id, p.customization_config])
        );
      } else if (isKioskRequest && kioskProductMap) {
        customizationProductMap = new Map(
          Array.from(kioskProductMap.entries()).map(([id, p]) => [id, p.customization_config])
        );
      }


      for (const item of rpcItems) {
        // Determine required_count from DB config or fall back to hardcoded map.
        let requiredCount: number | undefined;
        const cfgRaw = item.product_id !== null
          ? (customizationProductMap?.get(item.product_id) as { type?: string; required_count?: number } | null | undefined)
          : null;
        if (cfgRaw?.type === 'ingredient_pick' && typeof cfgRaw.required_count === 'number') {
          requiredCount = cfgRaw.required_count;
        } else {
          requiredCount = SERVER_CUSTOMIZATION_RULES[item.name_snapshot];
        }

        if (requiredCount !== undefined) {
          const notes = item.notes ?? '';
          const ingredientsPart = notes.split('| Nota:')[0];
          const ingredients = ingredientsPart
            .replace(/^Ingredientes:\s*/u, '')
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s.length > 0);
          if (ingredients.length !== requiredCount) {
            return jsonError(
              `"${item.name_snapshot}" requiere exactamente ${requiredCount} ingrediente(s).`
            );
          }
        }
      }
    }

    if (delivery_fee_cents !== undefined && !Number.isInteger(delivery_fee_cents)) {
      return jsonError('Invalid delivery fee');
    }
    if (Number.isInteger(delivery_fee_cents) && Number(delivery_fee_cents) < 0) {
      return jsonError('Invalid delivery fee');
    }
    const deliveryFeeApplies = type === 'DELIVERY' || type === 'TAKEOUT';
    const deliveryFee = deliveryFeeApplies
      ? Number.isInteger(delivery_fee_cents)
        ? Number(delivery_fee_cents)
        : 0
      : 0;
    const subtotal = rpcItems.reduce(
      (sum: number, item: RpcOrderItemInput) => sum + item.price_cents_snapshot * item.qty,
      0
    );
    const total = subtotal + deliveryFee;

    if (process.env.NODE_ENV === 'development') {
      console.log('[orders] items payload:', JSON.stringify(rpcItems));
      console.log(
        '[orders] rpcItems typeof product_id:',
        rpcItems.map((item) => typeof item.product_id)
      );
      console.log('[orders] rpcItems JSON:', JSON.stringify(rpcItems));
    }

    const { data, error: createError } = await supabase.rpc(
      'create_order_with_items',
      {
        p_type: type,
        p_customer_name: customer_name ?? null,
        p_customer_phone: customer_phone ?? null,
        p_address_json: address_json ?? null,
        p_notes: notes ?? null,
        p_subtotal_cents: subtotal,
        p_delivery_fee_cents: deliveryFee,
        p_total_cents: total,
        p_items: rpcItems
      }
    );

    if (createError) {
      if (process.env.NODE_ENV === 'development') {
        console.log('[orders] rpc error:', createError);
      }
      if (process.env.NODE_ENV === 'development') {
        return NextResponse.json(toJsonSafe({ error: createError, rpcItems }), { status: 500 });
      }
      const message = createError.message ?? 'Failed to create order';
      if (
        message.includes('create_order_with_items') ||
        message.includes('does not exist')
      ) {
        return jsonError(
          'RPC create_order_with_items is missing. Create it in Supabase SQL editor.',
          500
        );
      }
      throw new Error(message);
    }
    const rpcRow = Array.isArray(data) ? data[0] : data;
    const orderId = rpcRow?.order_id;
    const orderNumber = rpcRow?.order_number;

    if (process.env.NODE_ENV === 'development') {
      console.log('[orders] rpcRow:', rpcRow, 'orderId typeof:', typeof orderId);
    }

    if (typeof orderId !== 'string' && typeof orderId !== 'number') {
      throw new Error('Failed to create order');
    }
    if (!orderId) {
      throw new Error('Failed to create order');
    }

    const ticketText = buildTicketText({
      order_number: Number(orderNumber),
      type: type as (typeof ORDER_TYPES)[number],
      status: 'RECIBIDO',
      created_at: new Date().toISOString(),
      items: rpcItems,
      notes: notes ?? null,
      delivery_fee_cents: deliveryFee,
      total_cents: total,
      customer_name: customer_name ?? null,
      customer_phone: customer_phone ?? null,
      address_json: address_json ?? null,
    });

    const { error: ticketError } = await supabase
      .from('orders')
      .update({ ticket_text: ticketText })
      .eq('id', orderId);
    if (ticketError) {
      throw new Error(ticketError.message);
    }

    // Vincular customer_id si el pedido fue hecho por un cliente autenticado.
    // Nunca confiar en customer_id del body; siempre viene del token validado.
    if (customerId) {
      const { error: customerLinkError } = await supabase
        .from('orders')
        .update({ customer_id: customerId })
        .eq('id', orderId);
      if (customerLinkError) {
        throw new Error(`Failed to link customer: ${customerLinkError.message}`);
      }
    }

    if (isKioskRequest || isCustomerRequest) {
      return NextResponse.json(
        {
          order_id: String(orderId),
          order_number: Number(orderNumber),
          ticket_text: ticketText
        },
        { status: 200 }
      );
    }

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .single();
    if (orderError || !order) {
      throw new Error(orderError?.message ?? 'Order not found');
    }

    const { data: orderItems, error: itemsError } = await supabase
      .from('order_items')
      .select('*')
      .eq('order_id', orderId);
    if (itemsError) {
      throw new Error(itemsError.message);
    }

    const normalizedOrder = {
      ...order,
      id: String(order.id),
      order_number: Number(order.order_number),
      items: (orderItems ?? []).map((item) => toJsonSafe(item))
    };

    return NextResponse.json(
      toJsonSafe({
        order_id: String(order.id),
        order_number: Number(order.order_number),
        ticket_text: ticketText,
        order: normalizedOrder
      }),
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof StaffAuthError) {
      return jsonError(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : 'Unauthorized';
    const status = message.startsWith('Unauthorized') || message.startsWith('Missing') ? 401 : 500;
    return jsonError(message, status);
  }
}
