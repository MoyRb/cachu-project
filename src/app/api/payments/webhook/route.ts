import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    { disabled: true, reason: 'Webhook requires HMAC signature verification. Not yet implemented.' },
    { status: 410 },
  );
}
