import { describe, it, expect } from 'vitest';
import {
  isValidMode,
  isAllowedForMode,
  isStaffProtectedPath,
  isDriverProtectedPath,
} from '@/lib/app-mode';

describe('isValidMode', () => {
  it('accepts valid modes', () => {
    expect(isValidMode('customer')).toBe(true);
    expect(isValidMode('kiosk')).toBe(true);
    expect(isValidMode('staff')).toBe(true);
    expect(isValidMode('driver')).toBe(true);
  });

  it('rejects invalid modes', () => {
    expect(isValidMode('admin')).toBe(false);
    expect(isValidMode('')).toBe(false);
    expect(isValidMode('STAFF')).toBe(false);
  });
});

describe('isAllowedForMode — customer', () => {
  it('allows root and /cliente paths', () => {
    expect(isAllowedForMode('/', 'customer')).toBe(true);
    expect(isAllowedForMode('/cliente', 'customer')).toBe(true);
    expect(isAllowedForMode('/cliente/login', 'customer')).toBe(true);
    expect(isAllowedForMode('/cliente/registro', 'customer')).toBe(true);
  });

  it('allows shared auth and order API paths', () => {
    expect(isAllowedForMode('/staff/login', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/orders', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/orders/123', 'customer')).toBe(true);
    expect(isAllowedForMode('/api/auth/callback', 'customer')).toBe(true);
  });

  it('blocks kiosk, staff, and driver paths', () => {
    expect(isAllowedForMode('/kiosco', 'customer')).toBe(false);
    expect(isAllowedForMode('/caja', 'customer')).toBe(false);
    expect(isAllowedForMode('/cocina', 'customer')).toBe(false);
    expect(isAllowedForMode('/driver/orders', 'customer')).toBe(false);
    expect(isAllowedForMode('/api/driver/orders', 'customer')).toBe(false);
  });
});

describe('isAllowedForMode — kiosk', () => {
  it('allows root and /kiosco paths', () => {
    expect(isAllowedForMode('/', 'kiosk')).toBe(true);
    expect(isAllowedForMode('/kiosco', 'kiosk')).toBe(true);
    expect(isAllowedForMode('/kiosco/menu', 'kiosk')).toBe(true);
  });

  it('allows order and kiosk API paths', () => {
    expect(isAllowedForMode('/api/orders', 'kiosk')).toBe(true);
    expect(isAllowedForMode('/api/kiosk/session', 'kiosk')).toBe(true);
  });

  it('blocks staff, customer, and driver paths', () => {
    expect(isAllowedForMode('/caja', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/cliente', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/driver/orders', 'kiosk')).toBe(false);
    expect(isAllowedForMode('/staff/login', 'kiosk')).toBe(false);
  });
});

describe('isAllowedForMode — staff', () => {
  it('allows all paths', () => {
    expect(isAllowedForMode('/caja', 'staff')).toBe(true);
    expect(isAllowedForMode('/cocina/plancha', 'staff')).toBe(true);
    expect(isAllowedForMode('/staff/login', 'staff')).toBe(true);
    expect(isAllowedForMode('/api/orders/today', 'staff')).toBe(true);
    expect(isAllowedForMode('/driver/orders', 'staff')).toBe(true);
    expect(isAllowedForMode('/cliente', 'staff')).toBe(true);
  });
});

describe('isAllowedForMode — driver', () => {
  it('allows root and /driver paths', () => {
    expect(isAllowedForMode('/', 'driver')).toBe(true);
    expect(isAllowedForMode('/driver/login', 'driver')).toBe(true);
    expect(isAllowedForMode('/driver/orders', 'driver')).toBe(true);
  });

  it('allows driver API paths', () => {
    expect(isAllowedForMode('/api/driver/orders', 'driver')).toBe(true);
    expect(isAllowedForMode('/api/driver/orders/1/status', 'driver')).toBe(true);
  });

  it('blocks staff, kiosk, and customer paths', () => {
    expect(isAllowedForMode('/caja', 'driver')).toBe(false);
    expect(isAllowedForMode('/kiosco', 'driver')).toBe(false);
    expect(isAllowedForMode('/cliente', 'driver')).toBe(false);
    expect(isAllowedForMode('/api/orders/today', 'driver')).toBe(false);
  });
});

describe('isStaffProtectedPath', () => {
  it('protects /caja and kitchen paths', () => {
    expect(isStaffProtectedPath('/caja')).toBe(true);
    expect(isStaffProtectedPath('/cocina')).toBe(true);
    expect(isStaffProtectedPath('/cocina/plancha')).toBe(true);
    expect(isStaffProtectedPath('/staff/dashboard')).toBe(true);
  });

  it('does not protect /staff/login', () => {
    expect(isStaffProtectedPath('/staff/login')).toBe(false);
  });

  it('does not protect non-staff paths', () => {
    expect(isStaffProtectedPath('/driver/orders')).toBe(false);
    expect(isStaffProtectedPath('/cliente')).toBe(false);
  });
});

describe('isDriverProtectedPath', () => {
  it('protects /driver paths except /driver/login', () => {
    expect(isDriverProtectedPath('/driver/orders')).toBe(true);
    expect(isDriverProtectedPath('/driver/something')).toBe(true);
  });

  it('does not protect /driver/login', () => {
    expect(isDriverProtectedPath('/driver/login')).toBe(false);
  });

  it('does not protect non-driver paths', () => {
    expect(isDriverProtectedPath('/caja')).toBe(false);
    expect(isDriverProtectedPath('/cliente')).toBe(false);
  });
});
