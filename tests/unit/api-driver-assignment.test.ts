import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock('@/lib/staff-auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/staff-auth')>();
  return { ...actual, getStaffContext: vi.fn() };
});

import { getStaffContext } from '@/lib/staff-auth';
import { StaffAuthError } from '@/lib/staff-auth';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

function makeRequest(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: unknown } = {}
) {
  const { method = 'GET', headers = {}, body } = options;
  return new NextRequest(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function mockAdmin(ctx: { role: string; userId: string }) {
  vi.mocked(getStaffContext).mockResolvedValue({
    role: ctx.role as never,
    userId: ctx.userId,
    accessToken: 'test-token',
  });
}

function rejectWith403() {
  vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(403, 'Forbidden'));
}

// ─────────────────────────────────────────────────────────────
// GET /api/staff/drivers
// ─────────────────────────────────────────────────────────────
describe('GET /api/staff/drivers', () => {
  beforeEach(() => vi.resetModules());

  it('ADMIN gets driver list', async () => {
    mockAdmin({ role: 'ADMIN', userId: 'admin-uuid' });

    const driverRows = [
      { user_id: 'driver-1' },
      { user_id: 'driver-2' },
    ];

    const mockSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'admin-uuid' } }, error: null }),
        admin: {
          getUserById: vi
            .fn()
            .mockResolvedValueOnce({ data: { user: { email: 'driver1@example.com' } }, error: null })
            .mockResolvedValueOnce({ data: { user: { email: 'driver2@example.com' } }, error: null }),
        },
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        // drivers list query
        then: undefined,
        // resolve with driverRows
        mockResolvedValue: undefined,
      }),
    };

    // We need a chain that resolves for the staff_roles query
    const driversChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      // the final await resolves to driverRows
    };
    // Make the chain awaitable
    const driversPromise = Promise.resolve({ data: driverRows, error: null });
    driversChain.eq = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue(driversPromise),
    });

    const fullMock = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'admin-uuid' } }, error: null }),
        admin: {
          getUserById: vi
            .fn()
            .mockResolvedValueOnce({ data: { user: { email: 'driver1@example.com' } }, error: null })
            .mockResolvedValueOnce({ data: { user: { email: 'driver2@example.com' } }, error: null }),
        },
      },
      from: vi.fn().mockReturnValue(driversChain),
    };

    vi.mocked(getSupabaseAdmin).mockReturnValue(fullMock as never);

    const { GET } = await import('@/app/api/staff/drivers/route');
    const req = makeRequest('http://localhost/api/staff/drivers', {
      headers: { authorization: 'Bearer admin-token' },
    });
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.drivers)).toBe(true);
    expect(body.drivers.length).toBe(2);
    expect(body.drivers[0]).toHaveProperty('id');
    expect(body.drivers[0]).toHaveProperty('email');
  });

  it('PLANCHA gets 403', async () => {
    rejectWith403();
    const { GET } = await import('@/app/api/staff/drivers/route');
    const req = makeRequest('http://localhost/api/staff/drivers', {
      headers: { authorization: 'Bearer plancha-token' },
    });
    const res = await GET(req);
    expect(res.status).toBe(403);
  });
});

// ─────────────────────────────────────────────────────────────
// PATCH /api/orders/[id]/assign-driver
// ─────────────────────────────────────────────────────────────
describe('PATCH /api/orders/[id]/assign-driver', () => {
  beforeEach(() => vi.resetModules());

  it('ADMIN assigns driver returns 200', async () => {
    const driverUserId = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
    mockAdmin({ role: 'ADMIN', userId: 'admin-uuid' });

    // Build a mock that handles:
    // 1. staff_roles check for driverUserId (is_active=true, role=DRIVER)
    // 2. orders fetch (exists, type=DELIVERY)
    // 3. orders update
    // 4. driver_locations delete
    // 5. orders refetch
    const updatedOrder = { id: 1, order_number: 'ORD-001', driver_id: driverUserId };

    const staffCheckChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { role: 'DRIVER', is_active: true }, error: null }),
    };
    const orderFetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id: 1, type: 'DELIVERY', order_number: 'ORD-001', driver_id: null }, error: null }),
    };
    const orderUpdateChain = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    const deleteChain = {
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    const orderRefetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: updatedOrder, error: null }),
    };

    const mockSupabase = {
      auth: { getUser: vi.fn() },
      from: vi.fn()
        .mockReturnValueOnce(staffCheckChain)   // staff_roles validation
        .mockReturnValueOnce(orderFetchChain)   // orders fetch
        .mockReturnValueOnce(orderUpdateChain)  // orders update
        .mockReturnValueOnce(deleteChain)       // driver_locations delete
        .mockReturnValueOnce(orderRefetchChain) // orders refetch
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { PATCH } = await import('@/app/api/orders/[id]/assign-driver/route');
    const req = makeRequest('http://localhost/api/orders/1/assign-driver', {
      method: 'PATCH',
      headers: { authorization: 'Bearer admin-token' },
      body: { driver_id: driverUserId },
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.order.driver_id).toBe(driverUserId);
  });

  it('ADMIN unassigns driver (null)', async () => {
    mockAdmin({ role: 'ADMIN', userId: 'admin-uuid' });

    const orderFetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id: 1, type: 'DELIVERY', order_number: 'ORD-001', driver_id: 'old-driver' }, error: null }),
    };
    const orderUpdateChain = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    const deleteChain = {
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    const orderRefetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id: 1, order_number: 'ORD-001', driver_id: null }, error: null }),
    };

    const mockSupabase = {
      auth: { getUser: vi.fn() },
      from: vi.fn()
        .mockReturnValueOnce(orderFetchChain)   // orders fetch (no staff check when null)
        .mockReturnValueOnce(orderUpdateChain)  // orders update
        .mockReturnValueOnce(deleteChain)       // driver_locations delete
        .mockReturnValueOnce(orderRefetchChain) // orders refetch
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { PATCH } = await import('@/app/api/orders/[id]/assign-driver/route');
    const req = makeRequest('http://localhost/api/orders/1/assign-driver', {
      method: 'PATCH',
      headers: { authorization: 'Bearer admin-token' },
      body: { driver_id: null },
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.order.driver_id).toBeNull();
  });

  it('PLANCHA assign returns 403', async () => {
    rejectWith403();
    const { PATCH } = await import('@/app/api/orders/[id]/assign-driver/route');
    const req = makeRequest('http://localhost/api/orders/1/assign-driver', {
      method: 'PATCH',
      headers: { authorization: 'Bearer plancha-token' },
      body: { driver_id: 'some-uuid' },
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).toBe(403);
  });

  it('non-existent order returns 404', async () => {
    mockAdmin({ role: 'ADMIN', userId: 'admin-uuid' });

    const driverUserId = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
    const staffCheckChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { role: 'DRIVER', is_active: true }, error: null }),
    };
    const orderFetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null, error: { message: 'Not found' } }),
    };

    const mockSupabase = {
      auth: { getUser: vi.fn() },
      from: vi.fn()
        .mockReturnValueOnce(staffCheckChain)
        .mockReturnValueOnce(orderFetchChain),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { PATCH } = await import('@/app/api/orders/[id]/assign-driver/route');
    const req = makeRequest('http://localhost/api/orders/9999/assign-driver', {
      method: 'PATCH',
      headers: { authorization: 'Bearer admin-token' },
      body: { driver_id: driverUserId },
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: '9999' }) });
    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────────────────────
// GET /api/driver/orders — driver filter
// ─────────────────────────────────────────────────────────────
describe('GET /api/driver/orders — driver filter', () => {
  beforeEach(() => vi.resetModules());

  it('DRIVER token only gets own assigned orders', async () => {
    const driverUserId = 'driver-uuid-99';
    mockAdmin({ role: 'DRIVER', userId: driverUserId });

    const ordersChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
    };
    const mockSupabase = {
      auth: { getUser: vi.fn() },
      from: vi.fn().mockReturnValue(ordersChain),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { GET } = await import('@/app/api/driver/orders/route');
    const req = makeRequest('http://localhost/api/driver/orders', {
      headers: { authorization: 'Bearer driver-token' },
    });
    const res = await GET(req);
    expect(res.status).toBe(200);
    // Verify driver_id filter was applied by checking eq was called with driver_id
    const eqCalls = ordersChain.eq.mock.calls;
    const driverIdCall = eqCalls.find((c: unknown[]) => c[0] === 'driver_id');
    expect(driverIdCall).toBeDefined();
    expect(driverIdCall![1]).toBe(driverUserId);
  });

  it('ADMIN token gets all delivery orders', async () => {
    mockAdmin({ role: 'ADMIN', userId: 'admin-uuid' });

    const ordersChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [{ id: 1 }, { id: 2 }], error: null }),
    };
    const mockSupabase = {
      auth: { getUser: vi.fn() },
      from: vi.fn().mockReturnValue(ordersChain),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { GET } = await import('@/app/api/driver/orders/route');
    const req = makeRequest('http://localhost/api/driver/orders', {
      headers: { authorization: 'Bearer admin-token' },
    });
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.orders.length).toBe(2);
    // Ensure driver_id filter was NOT applied for ADMIN
    const eqCalls = ordersChain.eq.mock.calls;
    const driverIdCall = eqCalls.find((c: unknown[]) => c[0] === 'driver_id');
    expect(driverIdCall).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────
// PATCH /api/driver/orders/[id]/status — ownership check
// ─────────────────────────────────────────────────────────────
describe('PATCH /api/driver/orders/[id]/status — ownership', () => {
  beforeEach(() => vi.resetModules());

  it('DRIVER cannot EN_REPARTO on order assigned to other driver', async () => {
    const myDriverId = 'driver-mine';
    const otherDriverId = 'driver-other';
    mockAdmin({ role: 'DRIVER', userId: myDriverId });

    const orderFetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { id: 1, type: 'DELIVERY', status: 'LISTO_PARA_ENTREGAR', driver_id: otherDriverId },
        error: null,
      }),
    };
    const mockSupabase = {
      auth: { getUser: vi.fn() },
      from: vi.fn().mockReturnValue(orderFetchChain),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { PATCH } = await import('@/app/api/driver/orders/[id]/status/route');
    const req = makeRequest('http://localhost/api/driver/orders/1/status', {
      method: 'PATCH',
      headers: { authorization: 'Bearer driver-token' },
      body: { status: 'EN_REPARTO' },
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).toBe(403);
  });

  it('DRIVER can EN_REPARTO on own assigned order', async () => {
    const myDriverId = 'driver-mine';
    mockAdmin({ role: 'DRIVER', userId: myDriverId });

    const orderFetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { id: 1, type: 'DELIVERY', status: 'LISTO_PARA_ENTREGAR', driver_id: myDriverId },
        error: null,
      }),
    };
    const updateChain = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    const refetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { id: 1, order_number: 'ORD-001', status: 'EN_REPARTO', driver_id: myDriverId },
        error: null,
      }),
    };

    const mockSupabase = {
      auth: { getUser: vi.fn() },
      from: vi.fn()
        .mockReturnValueOnce(orderFetchChain)
        .mockReturnValueOnce(updateChain)
        .mockReturnValueOnce(refetchChain),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { PATCH } = await import('@/app/api/driver/orders/[id]/status/route');
    const req = makeRequest('http://localhost/api/driver/orders/1/status', {
      method: 'PATCH',
      headers: { authorization: 'Bearer driver-token' },
      body: { status: 'EN_REPARTO' },
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).toBe(200);
  });
});
