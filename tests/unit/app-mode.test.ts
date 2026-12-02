import { describe, it, expect } from 'vitest';
import { isAllowedForMode, isValidMode, isStaffProtectedPath, isDriverProtectedPath } from '@/lib/app-mode';

// ─────────────────────────────────────────────────────────────
// isValidMode
// ─────────────────────────────────────────────────────────────
describe('isValidMode', () => {
  it('accepts the four valid modes', () => {
    expect(isValidMode('customer')).toBe(true);
    expect(isValidMode('kiosk')).toBe(true);
    expect(isValidMode('staff')).toBe(true);
    expect(isValidMode('driver')).toBe(true);
  });

  it('rejects unknown modes', () => {
    expect(isValidMode('admin')).toBe(false);
    expect(isValidMode('')).toBe(false);
    expect(isValidMode('STAFF')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────
// customer mode — allow-list
// ─────────────────────────────────────────────────────────────
describe('isAllowedForMode — customer', () => {
  it('allows own paths', () => {
    expect(isAllowedForMode('/', 'customer')).toBe(true);
    expect(isAllowedForMode('/cliente', 'customer')).toBe(true);
    expect(isAllowedForMode('/cliente/login', 'customer')).toBe(true);
    expect(isAllowedForMode('/cliente/seguimiento/123', 'customer')).toBe(true);
    expect(isAllowedForMode('/staff/login', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/orders', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/orders/42', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/auth/callback', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/customer/register', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/customer/me', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/customer/history', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/customer/orders/1/tracking', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/customer/current-delivery', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/products', 'customer')).toBe(true);
  });

  it('blocks staff, driver and kiosk paths', () => {
    expect(isAllowedForMode('/caja', 'customer')).toBe(false);
    expect(isAllowedForMode('/cocina', 'customer')).toBe(false);
    expect(isAllowedForMode('/cocina/plancha', 'customer')).toBe(false);
    expect(isAllowedForMode('/driver/orders', 'customer')).toBe(false);
    expect(isAllowedForMode('/driver/login', 'customer')).toBe(false);
    expect(isAllowedForMode('/kiosco', 'customer')).toBe(false);
    expect(isAllowedForMode('/api/driver/orders', 'customer')).toBe(false);
    expect(isAllowedForMode('/api/driver/locations', 'customer')).toBe(false);
    expect(isAllowedForMode('/api/kiosk/token', 'customer')).toBe(false);
    expect(isAllowedForMode('/api/payments', 'customer')).toBe(false);
    expect(isAllowedForMode('/api/staff/drivers', 'customer')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────
// kiosk mode — allow-list
// ─────────────────────────────────────────────────────────────
describe('isAllowedForMode — kiosk', () => {
  it('allows own paths', () => {
    expect(isAllowedForMode('/', 'kiosk')).toBe(true);
    expect(isAllowedForMode('/kiosco', 'kiosk')).toBe(true);
    expect(isAllowedForMode('/kiosco/menu', 'kiosk')).toBe(true);
    expect(isAllowedForMode('/api/orders', 'kiosk')).toBe(true);
    expect(isAllowedForMode('/api/orders/99', 'kiosk')).toBe(true);
    expect(isAllowedForMode('/api/kiosk/token', 'kiosk')).toBe(true);
    expect(isAllowedForMode('/api/products', 'kiosk')).toBe(true);
  });

  it('blocks customer, staff and driver paths', () => {
    expect(isAllowedForMode('/cliente', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/staff/login', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/caja', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/driver/orders', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/api/driver/orders', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/api/driver/locations', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/api/payments', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/api/auth/callback', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/api/staff/drivers', 'kiosk')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────
// driver mode — allow-list
// ─────────────────────────────────────────────────────────────
describe('isAllowedForMode — driver', () => {
  it('allows own paths', () => {
    expect(isAllowedForMode('/', 'driver')).toBe(true);
    expect(isAllowedForMode('/driver', 'driver')).toBe(true);
    expect(isAllowedForMode('/driver/login', 'driver')).toBe(true);
    expect(isAllowedForMode('/driver/orders', 'driver')).toBe(true);
    expect(isAllowedForMode('/driver/history', 'driver')).toBe(true);
    expect(isAllowedForMode('/api/driver/orders', 'driver')).toBe(true);
    expect(isAllowedForMode('/api/driver/locations', 'driver')).toBe(true);
    expect(isAllowedForMode('/api/driver/orders/42/status', 'driver')).toBe(true);
    expect(isAllowedForMode('/api/driver/history', 'driver')).toBe(true);
  });

  it('blocks customer, kiosk and staff paths', () => {
    expect(isAllowedForMode('/cliente', 'driver')).toBe(false);
    expect(isAllowedForMode('/cliente/seguimiento/1', 'driver')).toBe(false);
    expect(isAllowedForMode('/caja', 'driver')).toBe(false);
    expect(isAllowedForMode('/cocina', 'driver')).toBe(false);
    expect(isAllowedForMode('/kiosco', 'driver')).toBe(false);
    expect(isAllowedForMode('/api/orders', 'driver')).toBe(false);
    expect(isAllowedForMode('/api/payments', 'driver')).toBe(false);
    expect(isAllowedForMode('/api/kiosk/token', 'driver')).toBe(false);
    expect(isAllowedForMode('/api/customer/orders/1/tracking', 'driver')).toBe(false);
    expect(isAllowedForMode('/api/staff/drivers', 'driver')).toBe(false);
    expect(isAllowedForMode('/ui-kit', 'driver')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────
// staff mode — allow-all
// ─────────────────────────────────────────────────────────────
describe('isAllowedForMode — staff', () => {
  it('allows all paths (auth enforced per route handler)', () => {
    expect(isAllowedForMode('/caja', 'staff')).toBe(true);
    expect(isAllowedForMode('/cocina', 'staff')).toBe(true);
    expect(isAllowedForMode('/driver/orders', 'staff')).toBe(true);
    expect(isAllowedForMode('/cliente/seguimiento/1', 'staff')).toBe(true);
    expect(isAllowedForMode('/api/driver/locations', 'staff')).toBe(true);
    expect(isAllowedForMode('/api/payments', 'staff')).toBe(true);
    expect(isAllowedForMode('/ui-kit', 'staff')).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────
// Cross-mode mutual exclusion: key routes blocked in every wrong mode
// ─────────────────────────────────────────────────────────────
describe('cross-mode isolation', () => {
  it('/api/driver/locations is accessible only in staff and driver modes', () => {
    expect(isAllowedForMode('/api/driver/locations', 'driver')).toBe(true);
    expect(isAllowedForMode('/api/driver/locations', 'staff')).toBe(true);
    expect(isAllowedForMode('/api/driver/locations', 'customer')).toBe(false);
    expect(isAllowedForMode('/api/driver/locations', 'kiosk')).toBe(false);
  });

  it('/api/customer/* is accessible only in staff and customer modes', () => {
    expect(isAllowedForMode('/api/customer/orders/1/tracking', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/customer/current-delivery', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/customer/orders/1/tracking', 'staff')).toBe(true);
    expect(isAllowedForMode('/api/customer/orders/1/tracking', 'driver')).toBe(false);
    expect(isAllowedForMode('/api/customer/orders/1/tracking', 'kiosk')).toBe(false);
  });

  it('/cliente/* is accessible only in staff and customer modes', () => {
    expect(isAllowedForMode('/cliente/seguimiento/5', 'customer')).toBe(true);
    expect(isAllowedForMode('/cliente/seguimiento/5', 'staff')).toBe(true);
    expect(isAllowedForMode('/cliente/seguimiento/5', 'driver')).toBe(false);
    expect(isAllowedForMode('/cliente/seguimiento/5', 'kiosk')).toBe(false);
  });

  it('/caja is accessible only in staff mode', () => {
    expect(isAllowedForMode('/caja', 'staff')).toBe(true);
    expect(isAllowedForMode('/caja', 'customer')).toBe(false);
    expect(isAllowedForMode('/caja', 'driver')).toBe(false);
    expect(isAllowedForMode('/caja', 'kiosk')).toBe(false);
  });

  it('/kiosco is accessible only in staff and kiosk modes', () => {
    expect(isAllowedForMode('/kiosco', 'kiosk')).toBe(true);
    expect(isAllowedForMode('/kiosco', 'staff')).toBe(true);
    expect(isAllowedForMode('/kiosco', 'customer')).toBe(false);
    expect(isAllowedForMode('/kiosco', 'driver')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────
// Auth gates
// ─────────────────────────────────────────────────────────────
describe('isStaffProtectedPath', () => {
  it('marks caja, cocina and non-login staff paths as protected', () => {
    expect(isStaffProtectedPath('/caja')).toBe(true);
    expect(isStaffProtectedPath('/cocina')).toBe(true);
    expect(isStaffProtectedPath('/cocina/plancha')).toBe(true);
    expect(isStaffProtectedPath('/staff/me')).toBe(true);
  });

  it('exempts /staff/login', () => {
    expect(isStaffProtectedPath('/staff/login')).toBe(false);
  });

  it('does not protect non-staff paths', () => {
    expect(isStaffProtectedPath('/driver/orders')).toBe(false);
    expect(isStaffProtectedPath('/cliente')).toBe(false);
    expect(isStaffProtectedPath('/kiosco')).toBe(false);
  });
});

describe('isDriverProtectedPath', () => {
  it('marks driver paths as protected', () => {
    expect(isDriverProtectedPath('/driver/orders')).toBe(true);
    expect(isDriverProtectedPath('/driver/history')).toBe(true);
  });

  it('exempts /driver/login', () => {
    expect(isDriverProtectedPath('/driver/login')).toBe(false);
  });

  it('does not protect non-driver paths', () => {
    expect(isDriverProtectedPath('/caja')).toBe(false);
    expect(isDriverProtectedPath('/cliente')).toBe(false);
  });
});
