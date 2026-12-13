import { NextRequest, NextResponse } from 'next/server'
import { pendingOrder, markPaid } from '@/lib/orders'

const SQUARE_BASE = process.env.SQUARE_ENVIRONMENT === 'production'
  ? 'https://connect.squareup.com'
  : 'https://connect.squareupsandbox.com'

// Charges a PENDING order's total (never an amount from the browser).
export async function POST(req: NextRequest) {
  const { sourceId, orderId } = await req.json().catch(() => ({}))
  if (typeof sourceId !== 'string' || !sourceId) return NextResponse.json({ error: 'Missing payment source' }, { status: 400 })
  const order = await pendingOrder(orderId)
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  const amount = Math.round(order.total * 100)
  const res = await fetch(`${SQUARE_BASE}/v2/payments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SQUARE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source_id: sourceId,
      idempotency_key: order.id,
      amount_money: { amount, currency: order.currency },
      location_id: process.env.SQUARE_LOCATION_ID,
      reference_id: order.id,
    }),
  })
  const data = await res.json()
  if (data.payment?.status === 'COMPLETED' && data.payment?.amount_money?.amount >= amount) {
    await markPaid(order.id, data.payment.id)
    return NextResponse.json({ success: true })
  }
  return NextResponse.json({ error: 'Payment was not completed' }, { status: 400 })
}
