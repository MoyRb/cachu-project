import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export type StaffRole = 'ADMIN' | 'PLANCHA' | 'FREIDORA' | 'EMPAQUETADO' | 'CAJA' | 'DRIVER';

export interface StaffContext {
  role: StaffRole;
  userId: string;        // uuid from auth.users
  accessToken: string;   // the verified Bearer token (for downstream use if needed)
}

export class StaffAuthError extends Error {
  statusCode: 401 | 403;

  constructor(statusCode: 401 | 403, message?: string) {
    super(message ?? (statusCode === 401 ? 'Unauthorized' : 'Forbidden'));
    this.statusCode = statusCode;
    this.name = 'StaffAuthError';
    // Restore prototype chain (required when extending built-ins in TypeScript)
    Object.setPrototypeOf(this, StaffAuthError.prototype);
  }
}

/**
 * Extracts the Bearer token from the Authorization header ONLY.
 * Never reads x-role, x-user-id, or any other header.
 */
export function extractBearerToken(request: NextRequest): string | null {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return match[1];
}

/**
 * Verifies the Bearer JWT server-side via Supabase admin, then checks the
 * staff_roles table. Returns a StaffContext on success.
 *
 * Throws StaffAuthError(401) for missing/invalid tokens.
 * Throws StaffAuthError(403) for valid tokens that have no active staff record.
 */
export async function getStaffContext(request: NextRequest): Promise<StaffContext> {
  // Step 1: Extract Bearer token — never trust x-role or x-user-id
  const token = extractBearerToken(request);
  if (!token) {
    throw new StaffAuthError(401);
  }

  // Step 2: Verify token server-side via Supabase admin (not local decode)
  const supabase = getSupabaseAdmin();
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);

  if (authError || !user) {
    throw new StaffAuthError(401);
  }

  // Step 3: Look up the staff record in staff_roles
  const { data: staffRecord, error: staffError } = await supabase
    .from('staff_roles')
    .select('role, is_active')
    .eq('user_id', user.id)
    .single();

  if (staffError || !staffRecord) {
    throw new StaffAuthError(403);
  }

  // Step 4: Ensure the account is active
  if (staffRecord.is_active === false) {
    throw new StaffAuthError(403, 'Account deactivated');
  }

  // Step 5: Return the verified context
  return {
    role: staffRecord.role as StaffRole,
    userId: user.id,
    accessToken: token,
  };
}

/**
 * Throws StaffAuthError(403) if the given role is not in the allowed list.
 */
export function ensureStaffRole(role: StaffRole, allowed: StaffRole[]): void {
  if (!allowed.includes(role)) {
    throw new StaffAuthError(403);
  }
}
