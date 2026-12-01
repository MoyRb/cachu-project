/**
 * App-isolation E2E tests — verifies driver API auth and mode-separation logic.
 *
 * These tests run against the Next.js dev server configured in STAFF mode
 * (NEXT_PUBLIC_APP_MODE=staff), which allows all routes. They test the
 * API-level DRIVER role enforcement directly, not middleware route blocking
 * (which is covered by unit tests in tests/unit/middleware-isolation.test.ts).
 */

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

// ── Driver API: GET /api/driver/orders ─────────────────────────────────────

test('driver GET /api/driver/orders returns delivery orders', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — run with local Supabase');

  const res = await request.get('/api/driver/orders', {
    headers: { Authorization: `Bearer ${auth!.driverToken}` },
  });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(Array.isArray(body.orders)).toBe(true);

  // The test delivery order (9003) should appear
  const deliveryOrder = body.orders.find(
    (o: { id: number }) => o.id === auth!.testDeliveryOrderId
  );
  expect(deliveryOrder).toBeDefined();
  expect(deliveryOrder.type).toBeUndefined(); // type not returned by API
  expect(typeof deliveryOrder.order_number).toBe('number');
});

test('driver GET /api/driver/orders returns 401 without token', async ({ request }) => {
  const res = await request.get('/api/driver/orders');
  expect(res.status()).toBe(401);
});

test('non-driver staff GET /api/driver/orders returns 403', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — run with local Supabase');

  // PLANCHA role cannot access driver endpoint
  const res = await request.get('/api/driver/orders', {
    headers: { Authorization: `Bearer ${auth!.planchaToken}` },
  });
  expect(res.status()).toBe(403);
});

test('customer token GET /api/driver/orders returns 403', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — run with local Supabase');

  // Customer has no staff_roles entry — should be 403
  const res = await request.get('/api/driver/orders', {
    headers: { Authorization: `Bearer ${auth!.customerToken}` },
  });
  expect(res.status()).toBe(403);
});

// ── Driver API: PATCH /api/driver/orders/:id/status ───────────────────────

test('driver PATCH status to EN_REPARTO succeeds', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — run with local Supabase');

  const res = await request.patch(
    `/api/driver/orders/${auth!.testDeliveryOrderId}/status`,
    {
      headers: {
        Authorization: `Bearer ${auth!.driverToken}`,
        'Content-Type': 'application/json',
      },
      data: { status: 'EN_REPARTO' },
    }
  );
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.order.status).toBe('EN_REPARTO');
  expect(body.order.driver_id).toBe(auth!.driverUserId);
});

test('driver PATCH status to ENTREGADO succeeds', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — run with local Supabase');

  const res = await request.patch(
    `/api/driver/orders/${auth!.testDeliveryOrderId}/status`,
    {
      headers: {
        Authorization: `Bearer ${auth!.driverToken}`,
        'Content-Type': 'application/json',
      },
      data: { status: 'ENTREGADO' },
    }
  );
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.order.status).toBe('ENTREGADO');
});

test('driver PATCH status with invalid value returns 400', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — run with local Supabase');

  const res = await request.patch(
    `/api/driver/orders/${auth!.testDeliveryOrderId}/status`,
    {
      headers: {
        Authorization: `Bearer ${auth!.driverToken}`,
        'Content-Type': 'application/json',
      },
      data: { status: 'RECIBIDO' },
    }
  );
  expect(res.status()).toBe(400);
});

test('non-driver PATCH /api/driver/orders/:id/status returns 403', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — run with local Supabase');

  const res = await request.patch(
    `/api/driver/orders/${auth!.testDeliveryOrderId}/status`,
    {
      headers: {
        Authorization: `Bearer ${auth!.planchaToken}`,
        'Content-Type': 'application/json',
      },
      data: { status: 'EN_REPARTO' },
    }
  );
  expect(res.status()).toBe(403);
});

// ── Admin access to driver endpoints ──────────────────────────────────────

test('ADMIN GET /api/driver/orders returns 200', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — run with local Supabase');

  const res = await request.get('/api/driver/orders', {
    headers: { Authorization: `Bearer ${auth!.adminToken}` },
  });
  expect(res.status()).toBe(200);
});
