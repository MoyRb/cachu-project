import { describe, it, expect } from 'vitest';

describe('GET /api/cron/cleanup-orders', () => {
  it('returns 410 Gone', async () => {
    const { GET } = await import('@/app/api/cron/cleanup-orders/route');
    const res = await GET();
    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.disabled).toBe(true);
  });
});

describe('POST /api/payments/webhook', () => {
  it('returns 410 Gone', async () => {
    const { POST } = await import('@/app/api/payments/webhook/route');
    const res = await POST();
    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.disabled).toBe(true);
  });
});
