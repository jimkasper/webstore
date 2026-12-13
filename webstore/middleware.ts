import { NextRequest, NextResponse } from 'next/server'

// The admin pages and the APIs that expose orders, customers or affiliate
// data need the admin login (HTTP Basic, ADMIN_USERNAME / ADMIN_PASSWORD).
// Without ADMIN_PASSWORD set they stay closed.

const ADMIN_PAGES = ['/dashboard', '/orders', '/customers', '/discounts', '/affiliates', '/reviews', '/settings']

function isAdminPath(req: NextRequest): boolean {
  const p = req.nextUrl.pathname
  if (p === '/products' || p === '/products/') return true // admin list; /products/<slug> is the store
  if (ADMIN_PAGES.some(a => p === a || p.startsWith(a + '/'))) return true
  if (p.startsWith('/api/shipping/label')) return true
  if ((p === '/api/orders' || p === '/api/affiliates') && req.method === 'GET') return true
  return false
}

function sameString(a: string, b: string): boolean {
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

export function middleware(req: NextRequest) {
  if (!isAdminPath(req)) return NextResponse.next()
  const user = process.env.ADMIN_USERNAME || 'admin'
  const pass = process.env.ADMIN_PASSWORD || ''
  if (pass.length < 12) return new NextResponse('Admin is disabled until ADMIN_PASSWORD (12+ characters) is set.', { status: 503 })
  const header = req.headers.get('authorization') ?? ''
  if (header.startsWith('Basic ')) {
    let decoded = ''
    try { decoded = atob(header.slice(6)) } catch { /* bad header */ }
    const i = decoded.indexOf(':')
    if (i > 0 && sameString(decoded.slice(0, i), user) && sameString(decoded.slice(i + 1), pass)) return NextResponse.next()
  }
  return new NextResponse('Sign in required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Store admin", charset="UTF-8"' } })
}

export const config = {
  matcher: ['/dashboard/:path*', '/orders/:path*', '/customers/:path*', '/discounts/:path*', '/affiliates/:path*', '/reviews/:path*', '/settings/:path*', '/products', '/api/:path*'],
}
