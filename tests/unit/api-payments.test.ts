import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock('@/lib/staff-auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/staff-auth')>();
  return { ...actual, getStaffContext: vi.fn() };
});

import { getStaffContext, StaffAuthError } from '@/lib/staff-auth';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { makeMockSupabaseAdmin } from '../helpers/mock-supabase';

function makePaymentRequest(body: object, auth?: string) {
  return new NextRequest('http://localhost/api/payments', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { authorization: auth } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/payments — authentication', () => {
  it('returns 401 when no auth header', async () => {
    vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(401, 'Unauthorized'));
    const { POST } = await import('@/app/api/payments/route');
    const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 1000 }));
    expect(res.status).toBe(401);
  });

  it('returns 401 when x-role ADMIN header sent instead of JWT', async () => {
    vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(401, 'Unauthorized'));
    const { POST } = await import('@/app/api/payments/route');
    const req = new NextRequest('http://localhost/api/payments', {
      method: 'POST',
      headers: { 'x-role': 'ADMIN', 'x-user-id': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: 1, amount_cents: 1000 }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('returns 403 when staff role is PLANCHA', async () => {
    vi.mocked(getStaffContext).mockRejectedValue(new StaffAuthError(403, 'Forbidden'));
    const { POST } = await import('@/app/api/payments/route');
    const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 1000 }, 'Bearer token'));
    expect(res.status).toBe(403);
  });
});

describe('POST /api/payments — amount validation (mocked RPC)', () => {
  beforeEach(() => {
    vi.mocked(getStaffContext).mockResolvedValue({
      role: 'ADMIN', userId: 'uuid-staff-1', accessToken: 'tok'
    });
  });

  it('returns 422 when amount does not match order total', async () => {
    const mockRpcResult = { data: { ok: false, reason: 'amount_mismatch', expected: 2000 }, error: null };
    const mockSupabase = { rpc: vi.fn().mockResolvedValue(mockRpcResult) };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);
    const { POST } = await import('@/app/api/payments/route');
    const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 999 }, 'Bearer tok'));
    expect(res.status).toBe(422);
  });

  it('returns 409 when order is already paid', async () => {
    const mockRpcResult = { data: { ok: false, reason: 'already_paid' }, error: null };
    const mockSupabase = { rpc: vi.fn().mockResolvedValue(mockRpcResult) };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);
    const { POST } = await import('@/app/api/payments/route');
    const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 1000 }, 'Bearer tok'));
    expect(res.status).toBe(409);
  });

  it('returns 200 on successful payment', async () => {
    const mockRpcResult = { data: { ok: true, payment_id: 42 }, error: null };
    const mockSupabase = { rpc: vi.fn().mockResolvedValue(mockRpcResult) };
    vi.mocked(getSupabaseAdmin).mockReturnValue(mockSupabase as never);
    const { POST } = await import('@/app/api/payments/route');
    const res = await POST(makePaymentRequest({ order_id: 1, amount_cents: 1000, method: 'cash' }, 'Bearer tok'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });
});
