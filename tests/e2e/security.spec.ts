import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { AuthState } from './globalSetup';

// ── Load auth state written by globalSetup ────────────────────────────────────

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

// Helper: query Supabase REST directly with service_role
async function restQuery(
  supabaseUrl: string,
  serviceRoleKey: string,
  table: string,
  filter: string
): Promise<Record<string, unknown>[]> {
  const r = await fetch(`${supabaseUrl}/rest/v1/${table}?${filter}`, {
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
  });
  if (!r.ok) throw new Error(`REST query ${table}: ${r.status}`);
  return r.json();
}

// ── Disabled endpoints (no DB needed) ────────────────────────────────────────

test('disabled cron returns 410', async ({ request }) => {
  const res = await request.get('/api/cron/cleanup-orders');
  expect(res.status()).toBe(410);
});

test('disabled webhook returns 410', async ({ request }) => {
  const res = await request.post('/api/payments/webhook', { data: { order_id: 1 } });
  expect(res.status()).toBe(410);
});

// ── Anonymous access to admin endpoints ──────────────────────────────────────

test('anonymous user cannot GET /api/orders (401)', async ({ request }) => {
  const res = await request.get('/api/orders');
  expect(res.status()).toBe(401);
});

test('anonymous user cannot POST /api/payments (401)', async ({ request }) => {
  const res = await request.post('/api/payments', {
    data: { order_id: 1, amount_cents: 1000, method: 'cash' },
  });
  expect(res.status()).toBe(401);
});

test('anonymous user cannot GET /api/orders/today (401)', async ({ request }) => {
  const res = await request.get('/api/orders/today');
  expect(res.status()).toBe(401);
});

// ── Fake header injection (CRITICAL-1 attack vector) ─────────────────────────

test('x-role ADMIN header alone returns 401 on /api/orders', async ({ request }) => {
  const res = await request.get('/api/orders', {
    headers: { 'x-role': 'ADMIN', 'x-user-id': '1' },
  });
  expect(res.status()).toBe(401);
});

test('x-role ADMIN header alone returns 401 on /api/payments', async ({ request }) => {
  const res = await request.post('/api/payments', {
    headers: { 'x-role': 'ADMIN', 'x-user-id': '1' },
    data: { order_id: 1, amount_cents: 1000, method: 'cash' },
  });
  expect(res.status()).toBe(401);
});

test('x-role PLANCHA cannot access /api/orders/today (401)', async ({ request }) => {
  const res = await request.get('/api/orders/today', {
    headers: { 'x-role': 'PLANCHA', 'x-user-id': '2' },
  });
  expect(res.status()).toBe(401);
});

// ── Middleware redirects ──────────────────────────────────────────────────────

test('unauthenticated request to /caja redirects to /staff/login', async ({ page }) => {
  await page.context().clearCookies();
  await page.goto('/caja');
  await expect(page).toHaveURL(/\/staff\/login/);
});

test('unauthenticated request to /cocina redirects to /staff/login', async ({ page }) => {
  await page.context().clearCookies();
  await page.goto('/cocina');
  await expect(page).toHaveURL(/\/staff\/login/);
});

// ── Requires real DB / staff account ─────────────────────────────────────────
// These tests run only when globalSetup created .auth/state.json (local Supabase running).
// Skip condition: !auth (state file absent means local Supabase not configured).

test('authenticated staff ADMIN can GET /api/orders (200)', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — start local Supabase and re-run');

  const res = await request.get('/api/orders', {
    headers: { Authorization: `Bearer ${auth!.adminToken}` },
  });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(Array.isArray(body.orders)).toBe(true);
});

test('staff PLANCHA cannot access /api/orders/today (403)', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — start local Supabase and re-run');

  const res = await request.get('/api/orders/today', {
    headers: { Authorization: `Bearer ${auth!.planchaToken}` },
  });
  expect(res.status()).toBe(403);
});

test('authenticated customer (no staff_roles entry) cannot GET /api/orders (403)', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — start local Supabase and re-run');

  // A customer has a valid Supabase JWT but no row in staff_roles → 403, not 401.
  const res = await request.get('/api/orders', {
    headers: { Authorization: `Bearer ${auth!.customerToken}` },
  });
  expect(res.status()).toBe(403);
});

test('staff ADMIN can register payment and customer history is updated', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — start local Supabase and re-run');

  const res = await request.post('/api/payments', {
    headers: { Authorization: `Bearer ${auth!.adminToken}` },
    data: {
      order_id:     auth!.testUnpaidOrderId,
      amount_cents: 10000,
      method:       'cash',
    },
  });

  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.ok).toBe(true);
  expect(typeof body.payment_id).toBe('number');
  expect(body.finalize_warning).toBeNull();

  // Verify customer_order_history row was created
  const history = await restQuery(
    auth!.supabaseUrl,
    auth!.serviceRoleKey,
    'customer_order_history',
    `original_order_id=eq.${auth!.testUnpaidOrderId}`
  );
  expect(history.length).toBe(1);
  expect(history[0].points_earned).toBe(1); // floor(10000 / 10000) = 1

  // Verify loyalty_accounts.points_int was incremented
  const loyalty = await restQuery(
    auth!.supabaseUrl,
    auth!.serviceRoleKey,
    'loyalty_accounts',
    `user_id=eq.${auth!.customerUserId}`
  );
  expect(loyalty.length).toBe(1);
  expect(loyalty[0].points_int).toBe(1);
});

test('reprinting ticket does not duplicate payment or points', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — start local Supabase and re-run');

  // Count payments before
  const before = await restQuery(
    auth!.supabaseUrl,
    auth!.serviceRoleKey,
    'payments',
    `order_id=eq.${auth!.testPaidOrderId}`
  );
  expect(before.length).toBe(1);

  // Call the ticket endpoint twice — must be idempotent
  for (let i = 0; i < 2; i++) {
    const res = await request.get(`/api/orders/${auth!.testPaidOrderId}/ticket`, {
      headers: { Authorization: `Bearer ${auth!.adminToken}` },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(typeof body.ticket_text).toBe('string');
  }

  // Payment count must be unchanged
  const after = await restQuery(
    auth!.supabaseUrl,
    auth!.serviceRoleKey,
    'payments',
    `order_id=eq.${auth!.testPaidOrderId}`
  );
  expect(after.length).toBe(before.length);
});

test('deactivated staff member gets 403 with valid JWT', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — start local Supabase and re-run');

  const res = await request.get('/api/orders', {
    headers: { Authorization: `Bearer ${auth!.inactiveToken}` },
  });
  expect(res.status()).toBe(403);
});

// ── Atomicity: finalization failure, rollback, anonymous orders, concurrency ──

test('finalization failure rolls back payment atomically', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — start local Supabase and re-run');

  // testNoLoyaltyOrderId has customer_id pointing to a UUID with no loyalty_accounts.
  // finalize_customer_purchase returns ok:false (loyalty_account_not_found),
  // process_staff_payment raises an exception, rolling back the whole transaction.
  const res = await request.post('/api/payments', {
    headers: { Authorization: `Bearer ${auth!.adminToken}` },
    data: {
      order_id:     auth!.testNoLoyaltyOrderId,
      amount_cents: 5000,
      method:       'cash',
    },
  });

  // The RPC exception propagates as a 500
  expect(res.status()).toBe(500);

  // Order must still be in pre-payment state (rollback verified)
  const orders = await restQuery(
    auth!.supabaseUrl, auth!.serviceRoleKey,
    'orders', `id=eq.${auth!.testNoLoyaltyOrderId}&select=payment_status`
  );
  expect(orders[0].payment_status).toBe('PENDIENTE');

  // No payment record must have been created (rollback verified)
  const payments = await restQuery(
    auth!.supabaseUrl, auth!.serviceRoleKey,
    'payments', `order_id=eq.${auth!.testNoLoyaltyOrderId}`
  );
  expect(payments.length).toBe(0);
});

test('anonymous order: payment commits without history or points', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — start local Supabase and re-run');

  // testAnonOrderId has customer_id IS NULL.
  // finalize_customer_purchase returns {ok:true, reason:'no_customer_id'} — no rollback.
  const res = await request.post('/api/payments', {
    headers: { Authorization: `Bearer ${auth!.adminToken}` },
    data: {
      order_id:     auth!.testAnonOrderId,
      amount_cents: 5000,
      method:       'cash',
    },
  });

  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.ok).toBe(true);
  expect(typeof body.payment_id).toBe('number');

  // No customer_order_history row for this anonymous order
  const history = await restQuery(
    auth!.supabaseUrl, auth!.serviceRoleKey,
    'customer_order_history', `original_order_id=eq.${auth!.testAnonOrderId}`
  );
  expect(history.length).toBe(0);
});

test('concurrent payment for same order: FOR UPDATE serializes, only one succeeds', async ({ request }) => {
  test.skip(!auth, 'Auth state not available — start local Supabase and re-run');

  // testConcurrentOrderId is a fresh unpaid anonymous order.
  // Both requests fire simultaneously; the DB FOR UPDATE lock serializes them.
  // Expected result: exactly one 200 and one 409 (already_paid).
  const makeReq = () => request.post('/api/payments', {
    headers: { Authorization: `Bearer ${auth!.adminToken}` },
    data: {
      order_id:     auth!.testConcurrentOrderId,
      amount_cents: 5000,
      method:       'cash',
    },
  });

  const [res1, res2] = await Promise.all([makeReq(), makeReq()]);
  const statuses = [res1.status(), res2.status()].sort((a, b) => a - b);
  expect(statuses).toEqual([200, 409]);

  // Exactly one payment record must exist
  const payments = await restQuery(
    auth!.supabaseUrl, auth!.serviceRoleKey,
    'payments', `order_id=eq.${auth!.testConcurrentOrderId}`
  );
  expect(payments.length).toBe(1);
});
