import { describe, it, expect } from 'vitest';

describe('GET /api/cron/cleanup-orders', () => {
  it('returns 410 Gone', async () => {
    const { GET } = await import('@/app/api/cron/cleanup-orders/route');
    const req = new Request('http://localhost/api/cron/cleanup-orders');
    const res = await GET(req as never);
    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.disabled).toBe(true);
  });
});

describe('POST /api/payments/webhook', () => {
  it('returns 410 Gone', async () => {
    const { POST } = await import('@/app/api/payments/webhook/route');
    const req = new Request('http://localhost/api/payments/webhook', { method: 'POST', body: '{}' });
    const res = await POST(req as never);
    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.disabled).toBe(true);
  });
});
