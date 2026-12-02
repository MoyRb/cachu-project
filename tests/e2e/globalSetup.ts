/**
 * Playwright global setup — creates local Supabase test fixtures for authenticated E2E tests.
 *
 * Reads .env.test.local for local Supabase credentials.
 * Saves auth tokens and fixture IDs to tests/e2e/.auth/state.json.
 * Skips silently if .env.test.local is missing or incomplete.
 */

import { FullConfig } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface AuthState {
  supabaseUrl: string;
  serviceRoleKey: string;
  anonKey: string;
  adminToken: string;
  adminUserId: string;
  planchaToken: string;
  customerToken: string;
  customerUserId: string;
  inactiveToken: string;
  driverToken: string;
  driverUserId: string;
  driver2Token: string;
  driver2UserId: string;
  customer2Token: string;
  customer2UserId: string;
  testUnpaidOrderId: number;
  testPaidOrderId: number;
  testDeliveryOrderId: number;
  testDelivery2OrderId: number;
  /** Order with customer_id pointing to a user with no loyalty_accounts — triggers finalize failure */
  testNoLoyaltyOrderId: number;
  /** Anonymous order (customer_id IS NULL) — finalize returns no_customer_id, payment commits */
  testAnonOrderId: number;
  /** Fresh unpaid order for concurrent-payment test */
  testConcurrentOrderId: number;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const EMAIL_ADMIN     = 'e2e-admin@test.cachu';
const EMAIL_PLANCHA   = 'e2e-plancha@test.cachu';
const EMAIL_INACTIVE  = 'e2e-inactive@test.cachu';
const EMAIL_CUSTOMER  = 'e2e-customer@test.cachu';
const EMAIL_DRIVER    = 'e2e-driver@test.cachu';
const EMAIL_DRIVER2   = 'e2e-driver2@test.cachu';
const EMAIL_CUSTOMER2 = 'e2e-customer2@test.cachu';
/** User with no loyalty_accounts entry — triggers loyalty_account_not_found in finalize */
const EMAIL_NOLOYALTY = 'e2e-noloyalty@test.cachu';
const TEST_PASSWORD  = 'E2eTestPass123!';
const STATE_PATH     = path.join(__dirname, '.auth', 'state.json');

// ── Helpers ───────────────────────────────────────────────────────────────────

function loadEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const env: Record<string, string> = {};
  for (const line of fs.readFileSync(filePath, 'utf-8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    env[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
  }
  return env;
}

function srHeaders(serviceRoleKey: string) {
  return {
    'Content-Type': 'application/json',
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
  };
}

async function adminPost(supabaseUrl: string, srk: string, path_: string, body: object) {
  const r = await fetch(`${supabaseUrl}${path_}`, {
    method: 'POST',
    headers: srHeaders(srk),
    body: JSON.stringify(body),
  });
  return r;
}

async function adminPut(supabaseUrl: string, srk: string, path_: string, body: object) {
  return fetch(`${supabaseUrl}${path_}`, {
    method: 'PUT',
    headers: srHeaders(srk),
    body: JSON.stringify(body),
  });
}

async function restInsert(
  supabaseUrl: string,
  srk: string,
  table: string,
  record: object
): Promise<Record<string, unknown>> {
  const r = await fetch(`${supabaseUrl}/rest/v1/${table}`, {
    method: 'POST',
    headers: { ...srHeaders(srk), Prefer: 'return=representation' },
    body: JSON.stringify(record),
  });
  if (!r.ok) throw new Error(`INSERT ${table}: ${r.status} ${await r.text()}`);
  const rows = await r.json() as Record<string, unknown>[];
  return rows[0];
}

async function restDel(supabaseUrl: string, srk: string, table: string, filter: string) {
  await fetch(`${supabaseUrl}/rest/v1/${table}?${filter}`, {
    method: 'DELETE',
    headers: srHeaders(srk),
  });
}

async function createOrGetUser(
  supabaseUrl: string,
  srk: string,
  email: string,
  password: string
): Promise<string> {
  const r = await adminPost(supabaseUrl, srk, '/auth/v1/admin/users', {
    email,
    password,
    email_confirm: true,
  });
  if (r.ok) {
    const d = await r.json() as { id: string };
    return d.id;
  }
  if (r.status === 422) {
    // User already exists — list and find
    const listR = await fetch(`${supabaseUrl}/auth/v1/admin/users?page=1&per_page=200`, {
      headers: srHeaders(srk),
    });
    const list = await listR.json() as { users: { id: string; email: string }[] };
    const existing = list.users?.find(u => u.email === email);
    if (existing) {
      await adminPut(supabaseUrl, srk, `/auth/v1/admin/users/${existing.id}`, { password });
      return existing.id;
    }
  }
  throw new Error(`Cannot create/get user ${email}: HTTP ${r.status}`);
}

async function signIn(supabaseUrl: string, anonKey: string, email: string, password: string): Promise<string> {
  const r = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anonKey },
    body: JSON.stringify({ email, password }),
  });
  if (!r.ok) throw new Error(`Sign-in failed for ${email}: ${await r.text()}`);
  const d = await r.json() as { access_token: string };
  return d.access_token;
}

// ── Main ──────────────────────────────────────────────────────────────────────

export default async function globalSetup(_: FullConfig) {
  const env = loadEnvFile(path.join(process.cwd(), '.env.test.local'));

  const supabaseUrl    = env.NEXT_PUBLIC_SUPABASE_URL   || '';
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY  || '';
  const anonKey        = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

  if (!supabaseUrl || !serviceRoleKey) {
    console.log('\n⚠  E2E global setup skipped: .env.test.local missing or incomplete.\n');
    return;
  }

  console.log('\n🔧 E2E global setup: creating test accounts and fixtures...');

  // ── 1. Auth users ──────────────────────────────────────────────────────────
  const [adminUserId, planchaUserId, inactiveUserId, customerUserId, driverUserId, driver2UserId, customer2UserId, noLoyaltyUserId] = await Promise.all([
    createOrGetUser(supabaseUrl, serviceRoleKey, EMAIL_ADMIN,      TEST_PASSWORD),
    createOrGetUser(supabaseUrl, serviceRoleKey, EMAIL_PLANCHA,    TEST_PASSWORD),
    createOrGetUser(supabaseUrl, serviceRoleKey, EMAIL_INACTIVE,   TEST_PASSWORD),
    createOrGetUser(supabaseUrl, serviceRoleKey, EMAIL_CUSTOMER,   TEST_PASSWORD),
    createOrGetUser(supabaseUrl, serviceRoleKey, EMAIL_DRIVER,     TEST_PASSWORD),
    createOrGetUser(supabaseUrl, serviceRoleKey, EMAIL_DRIVER2,    TEST_PASSWORD),
    createOrGetUser(supabaseUrl, serviceRoleKey, EMAIL_CUSTOMER2,  TEST_PASSWORD),
    createOrGetUser(supabaseUrl, serviceRoleKey, EMAIL_NOLOYALTY,  TEST_PASSWORD),
  ]);

  // ── 2. Staff roles (delete-first for idempotency) ─────────────────────────
  await restDel(supabaseUrl, serviceRoleKey, 'staff_roles', `user_id=in.(${adminUserId},${planchaUserId},${inactiveUserId},${driverUserId},${driver2UserId})`);
  await Promise.all([
    restInsert(supabaseUrl, serviceRoleKey, 'staff_roles', { user_id: adminUserId,    role: 'ADMIN',   is_active: true  }),
    restInsert(supabaseUrl, serviceRoleKey, 'staff_roles', { user_id: planchaUserId,  role: 'PLANCHA', is_active: true  }),
    restInsert(supabaseUrl, serviceRoleKey, 'staff_roles', { user_id: inactiveUserId, role: 'ADMIN',   is_active: false }),
    restInsert(supabaseUrl, serviceRoleKey, 'staff_roles', { user_id: driverUserId,   role: 'DRIVER',  is_active: true  }),
    restInsert(supabaseUrl, serviceRoleKey, 'staff_roles', { user_id: driver2UserId,  role: 'DRIVER',  is_active: true  }),
  ]);

  // noLoyaltyUser must NOT have a loyalty_accounts entry — delete any that exist.
  // (No staff_roles entry needed either.)
  await restDel(supabaseUrl, serviceRoleKey, 'loyalty_accounts', `user_id=eq.${noLoyaltyUserId}`);

  // ── 3. Loyalty accounts for customer and customer2 ────────────────────────
  await restDel(supabaseUrl, serviceRoleKey, 'loyalty_accounts', `user_id=eq.${customerUserId}`);
  // Also clear by username in case user was recreated with new UUID
  await restDel(supabaseUrl, serviceRoleKey, 'loyalty_accounts', 'username=eq.e2e_customer');
  await restInsert(supabaseUrl, serviceRoleKey, 'loyalty_accounts', {
    user_id: customerUserId,
    name: 'E2E Test Customer',
    username: 'e2e_customer',
    points_int: 0,
  });

  await restDel(supabaseUrl, serviceRoleKey, 'loyalty_accounts', `user_id=eq.${customer2UserId}`);
  await restDel(supabaseUrl, serviceRoleKey, 'loyalty_accounts', 'username=eq.e2e_customer2');
  await restInsert(supabaseUrl, serviceRoleKey, 'loyalty_accounts', {
    user_id: customer2UserId,
    name: 'E2E Test Customer 2',
    username: 'e2e_customer2',
    points_int: 0,
  });

  // ── 4. Test orders (clean up previous runs first) ─────────────────────────
  // order_numbers 9001/9002/9003/9004 are reserved for E2E tests
  // Clean up driver_locations first (avoids rate-limit 409 on repeated runs)
  await restDel(supabaseUrl, serviceRoleKey, 'driver_locations', `driver_id=in.(${driverUserId},${driver2UserId})`);
  await restDel(supabaseUrl, serviceRoleKey, 'orders', 'order_number=in.(9001,9002,9003,9004,9005,9006,9007)');

  // Unpaid order (10 000 cts = 1 loyalty point earned after payment)
  const unpaidOrder = await restInsert(supabaseUrl, serviceRoleKey, 'orders', {
    order_number:   9001,
    type:           'DINEIN',
    customer_name:  'E2E Test Customer',
    total_cents:    10000,
    subtotal_cents: 10000,
    customer_id:    customerUserId,
    payment_status: 'PENDIENTE',
  });
  const testUnpaidOrderId = unpaidOrder.id as number;

  // Pre-paid order for reprint test
  const paidOrder = await restInsert(supabaseUrl, serviceRoleKey, 'orders', {
    order_number:   9002,
    type:           'DINEIN',
    customer_name:  'E2E Test Customer',
    total_cents:    9900,
    subtotal_cents: 9900,
    customer_id:    customerUserId,
    payment_status: 'PAID',
    paid_at:        new Date().toISOString(),
    paid_by:        adminUserId,
    ticket_text:    '*** CACHU BURGER ***\nHamburguesa clásica x1 $99.00\nTOTAL: $99.00',
  });
  const testPaidOrderId = paidOrder.id as number;

  await restInsert(supabaseUrl, serviceRoleKey, 'payments', {
    order_id:    testPaidOrderId,
    provider:    'cash',
    status:      'APROBADO',
    amount_cents: 9900,
    method:      'cash',
  });

  // Delivery order for driver tests (order 9003 — belongs to customer + assigned to driver)
  const deliveryOrder = await restInsert(supabaseUrl, serviceRoleKey, 'orders', {
    order_number:      9003,
    type:              'DELIVERY',
    customer_name:     'E2E Delivery Customer',
    customer_phone:    '5551234567',
    address_json:      { street: 'Av. Siempre Viva 742', colonia: 'Springfield', city: 'CDMX' },
    total_cents:       15000,
    subtotal_cents:    13000,
    delivery_fee_cents: 2000,
    payment_status:    'PAID',
    status:            'LISTO_PARA_ENTREGAR',
    customer_id:       customerUserId,
    driver_id:         driverUserId,
  });
  const testDeliveryOrderId = deliveryOrder.id as number;

  // Delivery order 9004 — assigned to driver2
  const deliveryOrder2 = await restInsert(supabaseUrl, serviceRoleKey, 'orders', {
    order_number:      9004,
    type:              'DELIVERY',
    customer_name:     'E2E Delivery Customer 2',
    customer_phone:    '5559876543',
    address_json:      { street: 'Calle Falsa 123', colonia: 'Centro', city: 'CDMX' },
    total_cents:       12000,
    subtotal_cents:    10000,
    delivery_fee_cents: 2000,
    payment_status:    'PAID',
    status:            'LISTO_PARA_ENTREGAR',
    customer_id:       customer2UserId,
    driver_id:         driver2UserId,
  });
  const testDelivery2OrderId = deliveryOrder2.id as number;

  // Order 9005: noLoyaltyUserId is a real auth user with no loyalty_accounts entry.
  // finalize_customer_purchase will return {ok:false, reason:'loyalty_account_not_found'},
  // causing process_staff_payment to RAISE EXCEPTION and roll back the whole transaction.
  const noLoyaltyOrder = await restInsert(supabaseUrl, serviceRoleKey, 'orders', {
    order_number:   9005,
    type:           'DINEIN',
    customer_name:  'E2E No Loyalty',
    total_cents:    5000,
    subtotal_cents: 5000,
    customer_id:    noLoyaltyUserId,
    payment_status: 'PENDIENTE',
  });
  const testNoLoyaltyOrderId = noLoyaltyOrder.id as number;

  // Order 9006: anonymous (customer_id IS NULL) — finalize returns no_customer_id, payment commits.
  const anonOrder = await restInsert(supabaseUrl, serviceRoleKey, 'orders', {
    order_number:   9006,
    type:           'DINEIN',
    customer_name:  'E2E Anonymous',
    total_cents:    5000,
    subtotal_cents: 5000,
    payment_status: 'PENDIENTE',
  });
  const testAnonOrderId = anonOrder.id as number;

  // Order 9007: fresh unpaid order for concurrent payment test.
  const concurrentOrder = await restInsert(supabaseUrl, serviceRoleKey, 'orders', {
    order_number:   9007,
    type:           'DINEIN',
    customer_name:  'E2E Concurrent',
    total_cents:    5000,
    subtotal_cents: 5000,
    payment_status: 'PENDIENTE',
  });
  const testConcurrentOrderId = concurrentOrder.id as number;

  // ── 5. Sign in users ────────────────────────────────────────────────────────
  const [adminToken, planchaToken, inactiveToken, customerToken, driverToken, driver2Token, customer2Token] = await Promise.all([
    signIn(supabaseUrl, anonKey, EMAIL_ADMIN,     TEST_PASSWORD),
    signIn(supabaseUrl, anonKey, EMAIL_PLANCHA,   TEST_PASSWORD),
    signIn(supabaseUrl, anonKey, EMAIL_INACTIVE,  TEST_PASSWORD),
    signIn(supabaseUrl, anonKey, EMAIL_CUSTOMER,  TEST_PASSWORD),
    signIn(supabaseUrl, anonKey, EMAIL_DRIVER,    TEST_PASSWORD),
    signIn(supabaseUrl, anonKey, EMAIL_DRIVER2,   TEST_PASSWORD),
    signIn(supabaseUrl, anonKey, EMAIL_CUSTOMER2, TEST_PASSWORD),
  ]);

  // ── 6. Persist state ────────────────────────────────────────────────────────
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  const state: AuthState = {
    supabaseUrl,
    serviceRoleKey,
    anonKey,
    adminToken,
    adminUserId,
    planchaToken,
    customerToken,
    customerUserId,
    inactiveToken,
    driverToken,
    driverUserId,
    driver2Token,
    driver2UserId,
    customer2Token,
    customer2UserId,
    testUnpaidOrderId,
    testPaidOrderId,
    testDeliveryOrderId,
    testDelivery2OrderId,
    testNoLoyaltyOrderId,
    testAnonOrderId,
    testConcurrentOrderId,
  };
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));

  console.log(`✅ E2E fixtures ready — unpaid=${testUnpaidOrderId}, paid=${testPaidOrderId}, delivery=${testDeliveryOrderId}, delivery2=${testDelivery2OrderId}, noLoyalty=${testNoLoyaltyOrderId}, anon=${testAnonOrderId}, concurrent=${testConcurrentOrderId}\n`);
}
