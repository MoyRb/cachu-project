/**
 * App-mode route isolation logic.
 *
 * Four independent deployment modes share one repository:
 *   customer  — customer portal (/cliente/*)
 *   kiosk     — POS terminal (/kiosco/*)
 *   staff     — cashier + kitchen (/caja, /cocina/*, /staff/*)
 *   driver    — delivery (/driver/*)
 *
 * Exported as pure functions so they can be unit-tested without
 * importing Next.js runtime modules.
 */

export type AppMode = 'customer' | 'kiosk' | 'staff' | 'driver';

export const VALID_MODES: AppMode[] = ['customer', 'kiosk', 'staff', 'driver'];

export function isValidMode(mode: string): mode is AppMode {
  return VALID_MODES.includes(mode as AppMode);
}

/**
 * Returns true if the request path should be allowed through for the given mode.
 * This is an allow-list: anything not explicitly allowed is blocked (→ 404).
 *
 * Note: _next/*, static assets, favicon, manifest, sw.js are excluded from
 * the middleware matcher and therefore never reach this function.
 */
export function isAllowedForMode(pathname: string, mode: AppMode): boolean {
  switch (mode) {
    case 'customer':
      return (
        pathname === '/' ||
        pathname.startsWith('/cliente') ||
        pathname === '/staff/login' ||          // shared auth page
        pathname.startsWith('/api/orders') ||   // place / view own orders
        pathname.startsWith('/api/customer') || // register, me, history, tracking, current-delivery
        pathname === '/api/products' ||         // product catalog for ordering flow
        pathname.startsWith('/api/auth')        // Supabase auth callbacks
      );

    case 'kiosk':
      return (
        pathname === '/' ||
        pathname.startsWith('/kiosco') ||
        pathname.startsWith('/api/orders') ||   // place orders
        pathname.startsWith('/api/kiosk') ||    // kiosk-specific endpoints
        pathname === '/api/products'            // product catalog for menu display
      );

    case 'staff':
      // Staff has access to all paths; auth is enforced per route handler.
      return true;

    case 'driver':
      return (
        pathname === '/' ||
        pathname.startsWith('/driver') ||
        pathname.startsWith('/api/driver')
      );
  }
}

/** Paths in staff mode that require an authenticated session (UX redirect gate). */
export function isStaffProtectedPath(pathname: string): boolean {
  return (
    pathname === '/caja' ||
    pathname.startsWith('/cocina') ||
    (pathname.startsWith('/staff') && pathname !== '/staff/login')
  );
}

/** Paths in driver mode that require an authenticated session (UX redirect gate). */
export function isDriverProtectedPath(pathname: string): boolean {
  return pathname.startsWith('/driver') && pathname !== '/driver/login';
}
