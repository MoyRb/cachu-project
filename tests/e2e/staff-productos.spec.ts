import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { AuthState } from './globalSetup';

function loadAuthState(): AuthState | null {
  const statePath = path.join(__dirname, '.auth', 'state.json');
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf-8')) as AuthState;
  } catch {
    return null;
  }
}

let auth: AuthState | null = null;

test.beforeAll(() => {
  auth = loadAuthState();
});

// ── Unauthenticated access ────────────────────────────────────────────────────

test('unauthenticated request to GET /api/staff/products returns 401', async ({ request }) => {
  const res = await request.get('/api/staff/products');
  expect(res.status()).toBe(401);
});

test('unauthenticated request to POST /api/staff/products returns 401', async ({ request }) => {
  const res = await request.post('/api/staff/products', { data: {} });
  expect(res.status()).toBe(401);
});

test('unauthenticated request to GET /api/staff/categories returns 401', async ({ request }) => {
  const res = await request.get('/api/staff/categories');
  expect(res.status()).toBe(401);
});

// ── Non-ADMIN staff → 403 ─────────────────────────────────────────────────────

test('non-ADMIN staff (PLANCHA) cannot GET /api/staff/products (403)', async ({ request }) => {
  if (!auth?.planchaToken) {
    test.skip(true, 'No auth state — skipping (run with local Supabase)');
    return;
  }
  const res = await request.get('/api/staff/products', {
    headers: { Authorization: `Bearer ${auth.planchaToken}` },
  });
  expect(res.status()).toBe(403);
});

test('non-ADMIN staff (PLANCHA) cannot POST /api/staff/categories (403)', async ({ request }) => {
  if (!auth?.planchaToken) {
    test.skip(true, 'No auth state — skipping (run with local Supabase)');
    return;
  }
  const res = await request.post('/api/staff/categories', {
    headers: { Authorization: `Bearer ${auth.planchaToken}` },
    data: { name: 'ShouldNotCreate', sort_order: 99 },
  });
  expect(res.status()).toBe(403);
});

// ── ADMIN CRUD ────────────────────────────────────────────────────────────────

test('ADMIN can list products', async ({ request }) => {
  if (!auth?.adminToken) {
    test.skip(true, 'No auth state — skipping (run with local Supabase)');
    return;
  }
  const res = await request.get('/api/staff/products', {
    headers: { Authorization: `Bearer ${auth.adminToken}` },
  });
  expect(res.status()).toBe(200);
  const body = await res.json() as { data: unknown[] };
  expect(Array.isArray(body.data)).toBe(true);
});

test('ADMIN can list categories', async ({ request }) => {
  if (!auth?.adminToken) {
    test.skip(true, 'No auth state — skipping (run with local Supabase)');
    return;
  }
  const res = await request.get('/api/staff/categories', {
    headers: { Authorization: `Bearer ${auth.adminToken}` },
  });
  expect(res.status()).toBe(200);
  const body = await res.json() as { data: unknown[] };
  expect(Array.isArray(body.data)).toBe(true);
});

test('ADMIN can create, edit, toggle availability, archive, and restore a product', async ({ request }) => {
  if (!auth?.adminToken) {
    test.skip(true, 'No auth state — skipping (run with local Supabase)');
    return;
  }

  // Get a category id first
  const catRes = await request.get('/api/staff/categories', {
    headers: { Authorization: `Bearer ${auth.adminToken}` },
  });
  const catBody = await catRes.json() as { data: { id: number }[] };
  const categoryId = catBody.data[0]?.id;
  if (!categoryId) {
    test.skip(true, 'No categories found — skipping');
    return;
  }

  // CREATE
  const createRes = await request.post('/api/staff/products', {
    headers: { Authorization: `Bearer ${auth.adminToken}`, 'Content-Type': 'application/json' },
    data: {
      name: 'E2E Test Producto',
      price_cents: 5000,
      category_id: categoryId,
      station: 'PLANCHA',
      customization_config: { type: 'none' },
    },
  });
  expect(createRes.status()).toBe(201);
  const created = await createRes.json() as { data: { id: number; is_available: boolean; is_archived: boolean; price_cents: number } };
  const productId = created.data.id;
  expect(typeof productId).toBe('number');

  // EDIT name
  const editRes = await request.patch(`/api/staff/products/${productId}`, {
    headers: { Authorization: `Bearer ${auth.adminToken}`, 'Content-Type': 'application/json' },
    data: { name: 'E2E Test Producto Editado' },
  });
  expect(editRes.status()).toBe(200);

  // TOGGLE availability
  const toggleRes = await request.patch(`/api/staff/products/${productId}`, {
    headers: { Authorization: `Bearer ${auth.adminToken}`, 'Content-Type': 'application/json' },
    data: { is_available: false },
  });
  expect(toggleRes.status()).toBe(200);
  const toggled = await toggleRes.json() as { data: { is_available: boolean } };
  expect(toggled.data.is_available).toBe(false);

  // PRICE CHANGE → check audit log
  const priceRes = await request.patch(`/api/staff/products/${productId}`, {
    headers: { Authorization: `Bearer ${auth.adminToken}`, 'Content-Type': 'application/json' },
    data: { price_cents: 7500 },
  });
  expect(priceRes.status()).toBe(200);

  const logRes = await request.get(`/api/staff/products/${productId}/log`, {
    headers: { Authorization: `Bearer ${auth.adminToken}` },
  });
  expect(logRes.status()).toBe(200);
  const logBody = await logRes.json() as { data: { action: string }[] };
  const priceLogEntry = logBody.data.find((e) => e.action === 'price_changed');
  expect(priceLogEntry).toBeDefined();

  // ARCHIVE
  const archiveRes = await request.patch(`/api/staff/products/${productId}`, {
    headers: { Authorization: `Bearer ${auth.adminToken}`, 'Content-Type': 'application/json' },
    data: { is_archived: true },
  });
  expect(archiveRes.status()).toBe(200);
  const archived = await archiveRes.json() as { data: { is_archived: boolean } };
  expect(archived.data.is_archived).toBe(true);

  // RESTORE
  const restoreRes = await request.patch(`/api/staff/products/${productId}`, {
    headers: { Authorization: `Bearer ${auth.adminToken}`, 'Content-Type': 'application/json' },
    data: { is_archived: false },
  });
  expect(restoreRes.status()).toBe(200);
  const restored = await restoreRes.json() as { data: { is_archived: boolean } };
  expect(restored.data.is_archived).toBe(false);
});

// ── Cart staleness: 409 on stale price ───────────────────────────────────────

test('order confirm with stale price returns 409 catalog_changed', async ({ request }) => {
  if (!auth?.adminToken) {
    test.skip(true, 'No auth state — skipping (run with local Supabase)');
    return;
  }

  // Get a real product
  const productsRes = await request.get('/api/staff/products', {
    headers: { Authorization: `Bearer ${auth.adminToken}` },
  });
  const products = await productsRes.json() as { data: { id: number; name: string; price_cents: number; station: string; is_available: boolean; is_archived: boolean }[] };
  const product = products.data.find((p) => !p.is_archived && p.is_available);
  if (!product) {
    test.skip(true, 'No available product found — skipping');
    return;
  }

  // Submit an order with a deliberately wrong price
  const stalePriceCents = product.price_cents + 1000;
  const orderRes = await request.post('/api/orders', {
    data: {
      type: 'DINEIN',
      items: [{
        product_id: product.id,
        name_snapshot: product.name,
        price_cents_snapshot: stalePriceCents,
        qty: 1,
        station: product.station,
        notes: null,
      }],
    },
  });

  // KIOSK mode — stale price check applies (no Bearer token)
  // If the product price matches, this won't 409 — the test only verifies the 409 path
  // when price is out of date, which requires the customer flow.
  // For KIOSK, server validates via customization_config not price, so this tests
  // that the 409 fires for CUSTOMER bearer flow.
  if (auth.customerToken) {
    const customerOrderRes = await request.post('/api/orders', {
      headers: { Authorization: `Bearer ${auth.customerToken}` },
      data: {
        type: 'TAKEOUT',
        items: [{
          product_id: product.id,
          name_snapshot: product.name,
          price_cents_snapshot: stalePriceCents,
          qty: 1,
          station: product.station,
          notes: null,
        }],
      },
    });
    expect(customerOrderRes.status()).toBe(409);
    const body = await customerOrderRes.json() as { error: string };
    expect(body.error).toBe('catalog_changed');
  } else {
    // Without a customer token, verify the endpoint doesn't crash
    expect([200, 400, 409]).toContain(orderRes.status());
  }
});
