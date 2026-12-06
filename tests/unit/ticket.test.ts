import { describe, it, expect } from 'vitest';
import { buildTicketText } from '@/lib/printing/ticket';

const baseItems = [
  { name_snapshot: 'Hamburguesa Clásica', qty: 1, station: 'PLANCHA', price_cents_snapshot: 8900 },
];

// ---------------------------------------------------------------------------
// DINEIN — formato actual conservado
// ---------------------------------------------------------------------------
describe('buildTicketText — DINEIN', () => {
  it('contiene tipo y estado', () => {
    const text = buildTicketText({ order_number: 1, type: 'DINEIN', status: 'RECIBIDO', items: baseItems });
    expect(text).toContain('Comer aquí');
    expect(text).toContain('RECIBIDO');
  });

  it('no muestra bloque de contacto', () => {
    const text = buildTicketText({
      order_number: 1, type: 'DINEIN', status: 'RECIBIDO', items: baseItems,
      customer_name: 'Juan', customer_phone: '5551234567',
    });
    expect(text).not.toContain('Nombre:');
    expect(text).not.toContain('Cliente:');
    expect(text).not.toContain('Teléfono:');
  });
});

// ---------------------------------------------------------------------------
// TAKEOUT — nombre/teléfono opcionales
// ---------------------------------------------------------------------------
describe('buildTicketText — TAKEOUT', () => {
  it('no muestra bloque de contacto si no hay datos', () => {
    const text = buildTicketText({ order_number: 2, type: 'TAKEOUT', status: 'RECIBIDO', items: baseItems });
    expect(text).not.toContain('Cliente:');
    expect(text).not.toContain('Teléfono:');
  });

  it('no muestra bloque si nombre y teléfono son null', () => {
    const text = buildTicketText({
      order_number: 2, type: 'TAKEOUT', status: 'RECIBIDO', items: baseItems,
      customer_name: null, customer_phone: null,
    });
    expect(text).not.toContain('Cliente:');
  });

  it('no muestra bloque si nombre y teléfono son cadenas vacías', () => {
    const text = buildTicketText({
      order_number: 2, type: 'TAKEOUT', status: 'RECIBIDO', items: baseItems,
      customer_name: '', customer_phone: '  ',
    });
    expect(text).not.toContain('Cliente:');
    expect(text).not.toContain('Teléfono:');
  });

  it('muestra nombre y teléfono cuando están disponibles', () => {
    const text = buildTicketText({
      order_number: 2, type: 'TAKEOUT', status: 'RECIBIDO', items: baseItems,
      customer_name: 'María García', customer_phone: '5551234567',
    });
    expect(text).toContain('Cliente: María García');
    expect(text).toContain('Teléfono: 5551234567');
  });

  it('muestra solo nombre si no hay teléfono', () => {
    const text = buildTicketText({
      order_number: 2, type: 'TAKEOUT', status: 'RECIBIDO', items: baseItems,
      customer_name: 'María', customer_phone: null,
    });
    expect(text).toContain('Cliente: María');
    expect(text).not.toContain('Teléfono:');
  });

  it('muestra solo teléfono si no hay nombre', () => {
    const text = buildTicketText({
      order_number: 2, type: 'TAKEOUT', status: 'RECIBIDO', items: baseItems,
      customer_name: null, customer_phone: '5559998888',
    });
    expect(text).not.toContain('Cliente:');
    expect(text).toContain('Teléfono: 5559998888');
  });
});

// ---------------------------------------------------------------------------
// DELIVERY — bloque de entrega completo
// ---------------------------------------------------------------------------
describe('buildTicketText — DELIVERY', () => {
  it('siempre muestra encabezado "Datos de entrega"', () => {
    const text = buildTicketText({
      order_number: 3, type: 'DELIVERY', status: 'RECIBIDO', items: baseItems,
    });
    expect(text).toContain('Datos de entrega');
  });

  it('muestra bloque completo con todos los campos', () => {
    const text = buildTicketText({
      order_number: 3, type: 'DELIVERY', status: 'RECIBIDO', items: baseItems,
      customer_name: 'Carlos López',
      customer_phone: '5559876543',
      address_json: { street: 'Av. Independencia 456', neighborhood: 'Centro', references: 'Edificio azul' },
      delivery_fee_cents: 2000,
    });
    expect(text).toContain('Nombre: Carlos López');
    expect(text).toContain('Teléfono: 5559876543');
    expect(text).toContain('Dirección: Av. Independencia 456, Col. Centro');
    expect(text).toContain('Referencias: Edificio azul');
    expect(text).toContain('Envío:');
  });

  it('muestra solo calle cuando no hay colonia', () => {
    const text = buildTicketText({
      order_number: 3, type: 'DELIVERY', status: 'RECIBIDO', items: baseItems,
      address_json: { street: 'Calle 5', neighborhood: null },
    });
    expect(text).toContain('Dirección: Calle 5');
    expect(text).not.toContain('Col.');
  });

  it('muestra solo colonia cuando no hay calle', () => {
    const text = buildTicketText({
      order_number: 3, type: 'DELIVERY', status: 'RECIBIDO', items: baseItems,
      address_json: { street: '', neighborhood: 'Norte' },
    });
    expect(text).toContain('Colonia: Norte');
  });

  it('omite Referencias cuando son null o vacías', () => {
    const text = buildTicketText({
      order_number: 3, type: 'DELIVERY', status: 'RECIBIDO', items: baseItems,
      address_json: { street: 'Calle 1', neighborhood: 'Sur', references: null },
    });
    expect(text).not.toContain('Referencias:');
  });

  it('omite campos de contacto cuando son null o vacíos', () => {
    const text = buildTicketText({
      order_number: 4, type: 'DELIVERY', status: 'RECIBIDO', items: baseItems,
      customer_name: null, customer_phone: '', address_json: null,
    });
    expect(text).toContain('Datos de entrega');
    expect(text).not.toContain('Nombre:');
    expect(text).not.toContain('Teléfono:');
    expect(text).not.toContain('Dirección:');
  });

  it('trata address_json no-objeto como ausente', () => {
    const text = buildTicketText({
      order_number: 4, type: 'DELIVERY', status: 'RECIBIDO', items: baseItems,
      address_json: 'cadena-invalida',
    });
    expect(text).not.toContain('Dirección:');
  });
});

// ---------------------------------------------------------------------------
// Notas e ingredientes conservados
// ---------------------------------------------------------------------------
describe('buildTicketText — notas e ingredientes', () => {
  it('conserva ingredientes seleccionados en las notas del ítem', () => {
    const text = buildTicketText({
      order_number: 5, type: 'DELIVERY', status: 'RECIBIDO',
      customer_name: 'Ana', customer_phone: '5550001111',
      address_json: { street: 'Calle 1', neighborhood: 'Sur' },
      items: [{
        name_snapshot: 'Torta con 4 ingredientes',
        qty: 1, station: 'PLANCHA', price_cents_snapshot: 11500,
        notes: 'Ingredientes: Milanesa, Jamón, Tocino, Chorizo',
      }],
      notes: 'Sin cebolla en todo',
    });
    expect(text).toContain('Torta con 4 ingredientes');
    expect(text).toContain('Ingredientes: Milanesa, Jamón, Tocino, Chorizo');
    expect(text).toContain('Sin cebolla en todo');
  });

  it('no muestra línea Nota: si notes del ítem es null', () => {
    const text = buildTicketText({
      order_number: 6, type: 'DINEIN', status: 'RECIBIDO',
      items: [{ name_snapshot: 'Papas', qty: 1, station: 'FREIDORA', price_cents_snapshot: 4000, notes: null }],
    });
    expect(text).not.toContain('Nota:');
  });
});

// ---------------------------------------------------------------------------
// Totales
// ---------------------------------------------------------------------------
describe('buildTicketText — totales', () => {
  it('no muestra Envío cuando delivery_fee es 0', () => {
    const text = buildTicketText({
      order_number: 7, type: 'TAKEOUT', status: 'RECIBIDO', items: baseItems, delivery_fee_cents: 0,
    });
    expect(text).not.toContain('Envío:');
  });

  it('usa total_cents cuando se proporciona explícitamente', () => {
    const text = buildTicketText({
      order_number: 8, type: 'DINEIN', status: 'RECIBIDO', items: baseItems,
      delivery_fee_cents: 0, total_cents: 99900,
    });
    expect(text).toContain('$999');
  });
});
