import { vi } from 'vitest';

export function makeMockSupabaseAdmin(overrides?: {
  authUser?: { id: string } | null;
  authError?: { message: string } | null;
  staffRole?: { role: string; is_active: boolean } | null;
  staffError?: { message: string } | null;
}) {
  // IMPORTANT: authUser is null ONLY when authError is explicitly set, OR when
  // overrides.authUser is explicitly set to null. Never default to an ADMIN user
  // when auth fails — that would mask security bugs.
  const hasAuthError = overrides?.authError != null;
  const authUserExplicitlyNull = 'authUser' in (overrides ?? {}) && overrides!.authUser === null;
  const authUser = (hasAuthError || authUserExplicitlyNull) ? null : (overrides?.authUser ?? { id: 'uuid-staff-1' });
  const authError = overrides?.authError ?? null;
  const staffRoleExplicitlyNull = 'staffRole' in (overrides ?? {}) && overrides!.staffRole === null;
  const staffRole = staffRoleExplicitlyNull ? null : (overrides?.staffRole ?? { role: 'ADMIN', is_active: true });
  const staffError = overrides?.staffError ?? null;

  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: authUser },
        error: authError,
      }),
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: staffRole, error: staffError }),
    }),
  };
}
