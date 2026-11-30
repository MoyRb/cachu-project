import type { NextRequest } from 'next/server';

/**
 * Validates that a request comes from an authorized kiosk device.
 * Checks the x-kiosk-token header against KIOSK_DEVICE_TOKEN env var.
 * Returns false if env var is not set (kiosk mode not configured).
 * NEVER expose KIOSK_DEVICE_TOKEN via NEXT_PUBLIC_* env vars.
 */
export function validateKioskRequest(request: NextRequest): boolean {
  const deviceToken = process.env.KIOSK_DEVICE_TOKEN;
  if (!deviceToken) return false;
  const header = request.headers.get('x-kiosk-token');
  return header === deviceToken;
}
