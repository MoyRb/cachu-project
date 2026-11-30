import { NextRequest, NextResponse } from 'next/server';
import { getStaffContext, StaffAuthError } from '@/lib/staff-auth';

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const { role, userId } = await getStaffContext(request);
    return NextResponse.json({ role, userId });
  } catch (err) {
    if (err instanceof StaffAuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
