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

function mockDriver(ctx: { role: string; userId: string }) {
  vi.mocked(getStaffContext).mockResolvedValue({
    role: ctx.role as never,
    userId: ctx.userId,
    accessToken: 'test-token',
  });
}

// ─────────────────────────────────────────────────────────────
// POST /api/driver/locations
// ─────────────────────────────────────────────────────────────
describe('POST /api/driver/locations', () => {
  beforeEach(() => vi.resetModules());

  it('DRIVER posts valid location returns 200', async () => {
    mockDriver({ role: 'DRIVER', userId: 'driver-uuid-1' });

    // 1: orders fetch (order exists, EN_REPARTO, driver_id matches)
    const orderFetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { id: 1, type: 'DELIVERY', status: 'EN_REPARTO', driver_id: 'driver-uuid-1' },
        error: null,
      }),
    };
    // 2: driver_locations rate-limit check — no existing row
    const rateLimitChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    // 3: upsert
    const upsertChain = {
      upsert: vi.fn().mockResolvedValue({ error: null }),
    };

    const mockSupabase = {
      from: vi.fn()
        .mockReturnValueOnce(orderFetchChain)
        .mockReturnValueOnce(rateLimitChain)
        .mockReturnValueOnce(upsertChain),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { POST } = await import('@/app/api/driver/locations/route');
    const req = makeRequest('http://localhost/api/driver/locations', {
      method: 'POST',
      headers: { authorization: 'Bearer driver-token' },
      body: { order_id: 1, lat: 19.4, lng: -99.1 },
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });

  it('invalid lat (> 90) returns 422', async () => {
    mockDriver({ role: 'DRIVER', userId: 'driver-uuid-1' });
    vi.mocked(getSupabaseAdmin).mockReturnValue({} as never);

    const { POST } = await import('@/app/api/driver/locations/route');
    const req = makeRequest('http://localhost/api/driver/locations', {
      method: 'POST',
      headers: { authorization: 'Bearer driver-token' },
      body: { order_id: 1, lat: 91, lng: 0 },
    });
    const res = await POST(req);
    expect(res.status).toBe(422);
  });

  it('invalid lng (> 180) returns 422', async () => {
    mockDriver({ role: 'DRIVER', userId: 'driver-uuid-1' });
    vi.mocked(getSupabaseAdmin).mockReturnValue({} as never);

    const { POST } = await import('@/app/api/driver/locations/route');
    const req = makeRequest('http://localhost/api/driver/locations', {
      method: 'POST',
      headers: { authorization: 'Bearer driver-token' },
      body: { order_id: 1, lat: 0, lng: 181 },
    });
    const res = await POST(req);
    expect(res.status).toBe(422);
  });

  it('NaN lat returns 422', async () => {
    mockDriver({ role: 'DRIVER', userId: 'driver-uuid-1' });
    vi.mocked(getSupabaseAdmin).mockReturnValue({} as never);

    const { POST } = await import('@/app/api/driver/locations/route');
    // JSON.stringify(NaN) → "null", so pass as string to simulate the effect
    const req = new NextRequest('http://localhost/api/driver/locations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer driver-token' },
      body: JSON.stringify({ order_id: 1, lat: null, lng: 0 }),
    });
    const res = await POST(req);
    expect(res.status).toBe(422);
  });

  it('missing order_id returns 422', async () => {
    mockDriver({ role: 'DRIVER', userId: 'driver-uuid-1' });
    vi.mocked(getSupabaseAdmin).mockReturnValue({} as never);

    const { POST } = await import('@/app/api/driver/locations/route');
    const req = makeRequest('http://localhost/api/driver/locations', {
      method: 'POST',
      headers: { authorization: 'Bearer driver-token' },
      body: { lat: 10, lng: 10 },
    });
    const res = await POST(req);
    expect(res.status).toBe(422);
  });

  it('order not in EN_REPARTO returns 409', async () => {
    mockDriver({ role: 'DRIVER', userId: 'driver-uuid-1' });

    const orderFetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { id: 1, type: 'DELIVERY', status: 'LISTO_PARA_ENTREGAR', driver_id: 'driver-uuid-1' },
        error: null,
      }),
    };
    const mockSupabase = {
      from: vi.fn().mockReturnValueOnce(orderFetchChain),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { POST } = await import('@/app/api/driver/locations/route');
    const req = makeRequest('http://localhost/api/driver/locations', {
      method: 'POST',
      headers: { authorization: 'Bearer driver-token' },
      body: { order_id: 1, lat: 19.4, lng: -99.1 },
    });
    const res = await POST(req);
    expect(res.status).toBe(409);
  });

  it("order.driver_id !== auth.userId returns 403", async () => {
    mockDriver({ role: 'DRIVER', userId: 'my-driver' });

    const orderFetchChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { id: 1, type: 'DELIVERY', status: 'EN_REPARTO', driver_id: 'other-driver' },
        error: null,
      }),
    };
    const mockSupabase = {
      from: vi.fn().mockReturnValueOnce(orderFetchChain),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { POST } = await import('@/app/api/driver/locations/route');
    const req = makeRequest('http://localhost/api/driver/locations', {
      method: 'POST',
      headers: { authorization: 'Bearer driver-token' },
      body: { order_id: 1, lat: 19.4, lng: -99.1 },
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });
});

// ─────────────────────────────────────────────────────────────
// GET /api/customer/orders/[id]/tracking
// ─────────────────────────────────────────────────────────────
describe('GET /api/customer/orders/[id]/tracking', () => {
  beforeEach(() => vi.resetModules());

  it('customer gets location for own EN_REPARTO order returns 200', async () => {
    const customerId = 'customer-uuid-1';

    const mockSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: customerId } },
          error: null,
        }),
      },
      from: vi.fn()
        .mockReturnValueOnce({
          // orders fetch
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({
            data: { id: 1, status: 'EN_REPARTO', customer_id: customerId },
            error: null,
          }),
        })
        .mockReturnValueOnce({
          // driver_locations fetch
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({
            data: { lat: 19.4, lng: -99.1, updated_at: '2026-01-01T00:00:00Z' },
            error: null,
          }),
        }),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { GET } = await import('@/app/api/customer/orders/[id]/tracking/route');
    const req = makeRequest('http://localhost/api/customer/orders/1/tracking', {
      headers: { authorization: 'Bearer customer-token' },
    });
    const res = await GET(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.location).not.toBeNull();
    expect(body.location.lat).toBe(19.4);
    expect(body.location.lng).toBe(-99.1);
    expect(body.location.updated_at).toBe('2026-01-01T00:00:00Z');
    expect(body.order_status).toBe('EN_REPARTO');
  });

  it('returns null location when order not in EN_REPARTO', async () => {
    const customerId = 'customer-uuid-1';

    const mockSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: customerId } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValueOnce({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: { id: 1, status: 'LISTO_PARA_ENTREGAR', customer_id: customerId },
          error: null,
        }),
      }),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { GET } = await import('@/app/api/customer/orders/[id]/tracking/route');
    const req = makeRequest('http://localhost/api/customer/orders/1/tracking', {
      headers: { authorization: 'Bearer customer-token' },
    });
    const res = await GET(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.location).toBeNull();
    expect(body.order_status).toBe('LISTO_PARA_ENTREGAR');
  });

  it("customer cannot get tracking for another customer's order returns 404", async () => {
    const customerId = 'customer-uuid-1';

    const mockSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: customerId } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValueOnce({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: null,
          error: null,
        }),
      }),
    };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);

    const { GET } = await import('@/app/api/customer/orders/[id]/tracking/route');
    const req = makeRequest('http://localhost/api/customer/orders/99/tracking', {
      headers: { authorization: 'Bearer customer-token' },
    });
    const res = await GET(req, { params: Promise.resolve({ id: '99' }) });
    expect(res.status).toBe(404);
  });

  it('unauthenticated request returns 401', async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue({} as never);

    const { GET } = await import('@/app/api/customer/orders/[id]/tracking/route');
    const req = makeRequest('http://localhost/api/customer/orders/1/tracking');
    const res = await GET(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).toBe(401);
  });
});
