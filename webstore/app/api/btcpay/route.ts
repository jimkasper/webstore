import { NextRequest, NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { prisma } from '@/lib/prisma'
import { createInvoice, getInvoice } from '@/lib/btcpay'
import { pendingOrder, markPaid } from '@/lib/orders'

// Creates a BTCPay invoice for a PENDING order's total.
export async function POST(req: NextRequest) {
  const { orderId } = await req.json().catch(() => ({}))
  const order = await pendingOrder(orderId)
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  const invoice = await createInvoice(order.total, order.currency, order.id)
  await prisma.order.update({ where: { id: order.id }, data: { paymentRef: invoice.id } })
  return NextResponse.json({ checkoutLink: invoice.checkoutLink })
}

export async function GET(req: NextRequest) {
  const invoiceId = req.nextUrl.searchParams.get('id')
  if (!invoiceId || !/^[A-Za-z0-9]+$/.test(invoiceId)) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
  const status = await getInvoice(invoiceId)
  return NextResponse.json(status)
}

// BTCPay webhook. The body must carry a valid BTCPay-Sig for our webhook
// secret, and the invoice is re-read from BTCPay before the order is paid.
export async function PUT(req: NextRequest) {
  const secret = process.env.BTCPAY_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 })
  const raw = await req.text()
  const sig = req.headers.get('btcpay-sig') ?? ''
  const expected = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })

  const body = JSON.parse(raw)
  if (body.type === 'InvoiceSettled' && typeof body.invoiceId === 'string') {
    const invoice = await getInvoice(body.invoiceId)
    if (invoice.status === 'Settled') {
      const order = await prisma.order.findFirst({ where: { paymentRef: body.invoiceId, status: 'PENDING' } })
      if (order) await markPaid(order.id)
    }
  }
  return NextResponse.json({ received: true })
}
