import { describe, it, expect, vi, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock('@/lib/staff-auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/staff-auth')>();
  return { ...actual, getStaffContext: vi.fn() };
});

import { getStaffContext } from '@/lib/staff-auth';
import { StaffAuthError } from '@/lib/staff-auth';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { makeMockSupabaseAdmin } from '../helpers/mock-supabase';

function rejectWith401() {
  vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(401, 'Unauthorized'));
}

describe('GET /api/orders — rejects fake x-role headers', () => {
  it('returns 401 when x-role ADMIN header sent without valid JWT', async () => {
    rejectWith401();
    const { GET } = await import('@/app/api/orders/route');
    const req = new NextRequest('http://localhost/api/orders', {
      headers: { 'x-role': 'ADMIN', 'x-user-id': '1' },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('returns 401 when no auth at all', async () => {
    rejectWith401();
    const { GET } = await import('@/app/api/orders/route');
    const res = await GET(new NextRequest('http://localhost/api/orders'));
    expect(res.status).toBe(401);
  });
});

describe('GET /api/orders/today — ADMIN only', () => {
  it('returns 403 when staff is PLANCHA role', async () => {
    vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(403, 'Forbidden'));
    const { GET } = await import('@/app/api/orders/today/route');
    const res = await GET(new NextRequest('http://localhost/api/orders/today', {
      headers: { authorization: 'Bearer valid-but-wrong-role' },
    }));
    expect(res.status).toBe(403);
  });
});

describe('PATCH /api/order-items/[id] — rejects x-role', () => {
  it('returns 401 when x-role PLANCHA header sent without JWT', async () => {
    rejectWith401();
    const { PATCH } = await import('@/app/api/order-items/[id]/route');
    const req = new NextRequest('http://localhost/api/order-items/1', {
      method: 'PATCH',
      headers: { 'x-role': 'PLANCHA', 'x-user-id': '2' },
      body: JSON.stringify({ status: 'EN_PREPARACION' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).toBe(401);
  });
});

describe('PATCH /api/orders/[id]/printed — kiosk access', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('allows kiosk (no auth) to PATCH printed type=customer for any order_id', async () => {
    // This is intentional behavior for anonymous kiosk orders
    vi.stubEnv('KIOSK_DEVICE_TOKEN', 'test-kiosk-token');
    const mockSupabase = makeMockSupabaseAdmin();
    // Call 1: kiosk check — select id, customer_id
    const kioskCheckChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id: 1, customer_id: null }, error: null }),
    };
    // Call 2: select row for already-printed check
    const rowCheckChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id: 1, printed_customer_at: null, printed_packaging_at: null }, error: null }),
    };
    // Call 3: update — .update().eq().is() awaited directly
    const updateChain = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockResolvedValue({ error: null }),
    };
    // Call 4: select final updated row
    const finalChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { printed_customer_at: new Date().toISOString(), printed_packaging_at: null }, error: null }),
    };
    (mockSupabase.from as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(kioskCheckChain)
      .mockReturnValueOnce(rowCheckChain)
      .mockReturnValueOnce(updateChain)
      .mockReturnValueOnce(finalChain);
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);
    const { PATCH } = await import('@/app/api/orders/[id]/printed/route');
    const req = new NextRequest('http://localhost/api/orders/1/printed', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-kiosk-token': 'test-kiosk-token',
      },
      body: JSON.stringify({ type: 'customer' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: '1' }) });
    expect(res.status).not.toBe(401);
  });
});
