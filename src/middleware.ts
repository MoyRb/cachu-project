import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import {
  type AppMode,
  isValidMode,
  isAllowedForMode,
  isStaffProtectedPath,
  isDriverProtectedPath,
} from '@/lib/app-mode';

const rawMode = process.env.NEXT_PUBLIC_APP_MODE ?? 'customer';
const appMode: AppMode = isValidMode(rawMode) ? rawMode : 'customer';

function buildSupabaseClient(request: NextRequest, response: NextResponse) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ── 1. App-mode isolation ────────────────────────────────────────────────
  // Block routes that don't belong to this deployment mode (returns 404).
  // Staff mode is allow-all; auth is enforced per route handler.
  if (!isAllowedForMode(pathname, appMode)) {
    return new NextResponse(null, { status: 404 });
  }

  // ── 2. Staff authentication gate (UX redirect, not the security layer) ───
  // getStaffContext() in each API route handler is the actual security gate.
  if (appMode === 'staff' && isStaffProtectedPath(pathname)) {
    const response = NextResponse.next();
    const supabase = buildSupabaseClient(request, response);
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      const url = request.nextUrl.clone();
      url.pathname = '/staff/login';
      url.search = '';
      return NextResponse.redirect(url);
    }
    return response;
  }

  // ── 3. Driver authentication gate ────────────────────────────────────────
  if (appMode === 'driver' && isDriverProtectedPath(pathname)) {
    const response = NextResponse.next();
    const supabase = buildSupabaseClient(request, response);
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      const url = request.nextUrl.clone();
      url.pathname = '/driver/login';
      url.search = '';
      return NextResponse.redirect(url);
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  // Run on all page and API routes; exclude Next.js internals and static assets.
  matcher: [
    '/caja',
    '/cocina/:path*',
    '/staff/:path*',
    '/kiosco/:path*',
    '/cliente/:path*',
    '/driver/:path*',
    '/api/:path*',
    '/print/:path*',
    '/ui-kit/:path*',
  ],
};
