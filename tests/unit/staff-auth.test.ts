import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: vi.fn() }));

import { getStaffContext, ensureStaffRole, StaffAuthError } from '@/lib/staff-auth';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { makeMockSupabaseAdmin } from '../helpers/mock-supabase';

function makeRequest(authHeader?: string) {
  return new NextRequest('http://localhost/api/test', {
    headers: authHeader ? { authorization: authHeader } : {},
  });
}

describe('getStaffContext', () => {
  it('returns StaffContext for valid token and active staff', async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeMockSupabaseAdmin({ staffRole: { role: 'ADMIN', is_active: true } }) as never
    );
    const ctx = await getStaffContext(makeRequest('Bearer valid-token'));
    expect(ctx.role).toBe('ADMIN');
    expect(ctx.userId).toBe('uuid-staff-1');
  });

  it('throws StaffAuthError 401 when no bearer token', async () => {
    await expect(getStaffContext(makeRequest())).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('throws StaffAuthError 401 when x-role header sent instead of Bearer token', async () => {
    // The classic CRITICAL-1 attack vector
    const req = new NextRequest('http://localhost/api/test', {
      headers: { 'x-role': 'ADMIN', 'x-user-id': '1' },
    });
    await expect(getStaffContext(req)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('throws StaffAuthError 401 when Supabase rejects the JWT', async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeMockSupabaseAdmin({ authUser: null, authError: { message: 'Invalid JWT' } }) as never
    );
    await expect(getStaffContext(makeRequest('Bearer bad-token'))).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('throws StaffAuthError 403 when staff record not found in staff_roles', async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeMockSupabaseAdmin({ staffRole: null }) as never
    );
    await expect(getStaffContext(makeRequest('Bearer valid-token'))).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('throws StaffAuthError 403 when staff is_active = false', async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeMockSupabaseAdmin({ staffRole: { role: 'PLANCHA', is_active: false } }) as never
    );
    await expect(getStaffContext(makeRequest('Bearer valid-token'))).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});

describe('ensureStaffRole', () => {
  it('passes when role is in allowed list', () => {
    expect(() => ensureStaffRole('ADMIN', ['ADMIN', 'CAJA'])).not.toThrow();
  });

  it('throws StaffAuthError 403 when role is not in allowed list', () => {
    expect(() => ensureStaffRole('PLANCHA', ['ADMIN', 'CAJA'])).toThrow(StaffAuthError);
  });
});
