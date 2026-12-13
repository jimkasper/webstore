import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { priceCart } from '@/lib/orders'
import { quoteRates } from '@/lib/shipping/quote'

// Creates a PENDING order priced on the server. Payment routes then charge
// order.total and mark it PAID once the provider confirms; nothing here
// fulfils the order or sends download links.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const { items, customerEmail, customerName, shippingAddress, paymentMethod, shippingService, discountCode, affiliateCode } = body
  if (typeof customerEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail) || customerEmail.length > 254) {
    return NextResponse.json({ error: 'A valid email is required' }, { status: 400 })
  }

  let priced
  try {
    priced = await priceCart(items, discountCode)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 })
  }

  const physical = await prisma.product.count({ where: { id: { in: priced.items.map(i => i.productId) }, type: 'PHYSICAL' } })
  let shipping = 0
  if (physical > 0) {
    const a = shippingAddress ?? {}
    const to = { name: String(customerName ?? ''), street1: String(a.address ?? ''), city: String(a.city ?? ''), state: String(a.state ?? ''), zip: String(a.zip ?? ''), country: String(a.country ?? 'US') }
    const rates = await quoteRates(to).catch(() => [])
    const rate = rates.find(r => r.service === shippingService)
    if (!rate) return NextResponse.json({ error: 'That shipping option is no longer available. Please choose again.' }, { status: 400 })
    shipping = rate.rate
  }

  const affiliate = affiliateCode ? await prisma.affiliate.findFirst({ where: { code: String(affiliateCode), active: true } }) : null
  const total = Math.round((Math.max(0, priced.subtotal - priced.discount) + shipping) * 100) / 100

  const order = await prisma.order.create({
    data: {
      status: 'PENDING', subtotal: priced.subtotal, tax: 0, shipping, total,
      paymentMethod: typeof paymentMethod === 'string' ? paymentMethod.slice(0, 32) : null,
      customerEmail, customerName: String(customerName ?? '').slice(0, 200), shippingAddress: shippingAddress ?? undefined,
      discountCodeId: priced.discountCodeId, affiliateId: affiliate?.id ?? null,
      items: { create: priced.items },
    },
  })
  if (affiliate) {
    await prisma.affiliateClick.updateMany({ where: { affiliateId: affiliate.id, orderId: null }, data: { orderId: order.id } })
  }

  return NextResponse.json({ orderId: order.id, total })
}

// Listing orders is admin-only: middleware.ts requires the admin login for
// GET /api/orders.
export async function GET() {
  const orders = await prisma.order.findMany({ orderBy: { createdAt: 'desc' }, include: { items: true }, take: 100 })
  return NextResponse.json(orders)
}
