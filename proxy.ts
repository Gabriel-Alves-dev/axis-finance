import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { COOKIE, verifySession } from '@/lib/session';

// rotas que não exigem login
const PUBLIC = ['/login', '/api/login', '/api/webhooks/pluggy'];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + '/'))) return NextResponse.next();

  // sincronização agendada (cron da VPS) usa um token próprio
  const cron = process.env.CRON_TOKEN;
  if (pathname === '/api/sync' && cron && req.headers.get('x-cron-token') === cron) return NextResponse.next();

  if (await verifySession(req.cookies.get(COOKIE)?.value)) return NextResponse.next();

  if (pathname.startsWith('/api/')) return Response.json({ error: 'unauthorized' }, { status: 401 });
  return NextResponse.redirect(new URL('/login', req.url));
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
