import { test, expect } from '@playwright/test';

// ── Disabled endpoints (no DB needed) ────────────────────────────────────

test('disabled cron returns 410', async ({ request }) => {
  const res = await request.get('/api/cron/cleanup-orders');
  expect(res.status()).toBe(410);
});

test('disabled webhook returns 410', async ({ request }) => {
  const res = await request.post('/api/payments/webhook', { data: { order_id: 1 } });
  expect(res.status()).toBe(410);
});

// ── Anonymous access to admin endpoints ───────────────────────────────────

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

// ── Fake header injection (CRITICAL-1 attack vector) ─────────────────────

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

// ── Middleware redirects ──────────────────────────────────────────────────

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

// ── Requires real DB / staff account (skipped without credentials) ────────

test.skip('authenticated staff can GET /api/orders (200)', async ({ request }) => {
  // requires: staff account in staff_roles table with role ADMIN
  // set env STAFF_TEST_EMAIL and STAFF_TEST_PASSWORD to run
});

test.skip('staff PLANCHA cannot access /api/orders/today (403)', async ({ request }) => {
  // requires: staff account with role PLANCHA in staff_roles
});

test.skip('authenticated customer cannot GET /api/orders (401)', async ({ request }) => {
  // requires: customer account with valid JWT
});

test.skip('staff can register payment and customer history is updated', async ({ request }) => {
  // requires: staff ADMIN or CAJA account + existing unpaid order
});

test.skip('reprinting ticket does not duplicate payment or points', async ({ request }) => {
  // requires: existing paid order
});

test.skip('deactivated staff member gets 403 with valid JWT', async ({ request }) => {
  // requires: staff account with is_active = false in staff_roles
});
