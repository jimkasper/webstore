import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export async function POST(req: NextRequest) {
  const { code } = await req.json()
  const affiliate = await prisma.affiliate.findUnique({ where: { code } })
  if (!affiliate || !affiliate.active) return NextResponse.json({ error: 'Invalid code' }, { status: 404 })
  // No IP address is stored: a click count is all affiliate payouts need.
  await prisma.affiliateClick.create({ data: { affiliateId: affiliate.id } })
  return NextResponse.json({ ok: true })
}

// Admin only (middleware.ts).
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code')
  if (!code) return NextResponse.json({ error: 'Missing code' }, { status: 400 })
  const affiliate = await prisma.affiliate.findUnique({ where: { code }, include: { clicks: true, orders: { select: { total: true } } } })
  if (!affiliate) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(affiliate)
}
