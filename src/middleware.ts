import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

const appMode = process.env.NEXT_PUBLIC_APP_MODE ?? 'customer';

const isStaffPath = (p: string) =>
  p === '/caja' || p.startsWith('/cocina') || p.startsWith('/staff');

const isCustomerPath = (p: string) =>
  p.startsWith('/cliente') || p.startsWith('/kiosco') || p === '/';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Never touch customer/kiosk paths — prevents redirect loops
  if (isCustomerPath(pathname)) {
    return NextResponse.next();
  }

  // Customer mode: redirect staff pages to /kiosco (preserves V1 behavior)
  if (appMode === 'customer' && isStaffPath(pathname) && pathname !== '/staff/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/kiosco';
    url.search = '';
    return NextResponse.redirect(url);
  }

  // Staff paths: check session cookie presence using @supabase/ssr
  // NOTE: supabase.auth.getSession() reads from the cookie but does NOT
  // cryptographically verify the JWT — this is a UX redirect gate only.
  // Actual security enforcement happens in API routes via getUser(token).
  if (isStaffPath(pathname) && pathname !== '/staff/login') {
    const response = NextResponse.next();
    const supabase = createServerClient(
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
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      const url = request.nextUrl.clone();
      url.pathname = '/staff/login';
      url.search = '';
      return NextResponse.redirect(url);
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/cocina/:path*', '/caja', '/staff/:path*', '/ui-kit/:path*'],
};
