import { NextRequest, NextResponse } from 'next/server'
import { pendingOrder, markPaid } from '@/lib/orders'

const PAYPAL_BASE = process.env.PAYPAL_MODE === 'live'
  ? 'https://api-m.paypal.com'
  : 'https://api-m.sandbox.paypal.com'

async function getAccessToken(): Promise<string> {
  const res = await fetch(`${PAYPAL_BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  })
  const data = await res.json()
  return data.access_token
}

// Creates a PayPal order for one of our PENDING orders, for its total.
export async function POST(req: NextRequest) {
  const { orderId } = await req.json().catch(() => ({}))
  const order = await pendingOrder(orderId)
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  const token = await getAccessToken()
  const res = await fetch(`${PAYPAL_BASE}/v2/checkout/orders`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'PayPal-Request-Id': `order-${order.id}` },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [{ amount: { currency_code: order.currency, value: order.total.toFixed(2) }, reference_id: order.id }],
    }),
  })
  const data = await res.json()
  return NextResponse.json({ id: data.id })
}

// Captures the payment and marks our order paid only if PayPal says the
// capture completed, for this order, for the full amount.
export async function PUT(req: NextRequest) {
  const { paypalOrderId, ourOrderId } = await req.json().catch(() => ({}))
  if (typeof paypalOrderId !== 'string' || !/^[A-Z0-9]+$/.test(paypalOrderId)) return NextResponse.json({ error: 'Invalid PayPal order' }, { status: 400 })
  const order = await pendingOrder(ourOrderId)
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  const token = await getAccessToken()
  const res = await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${paypalOrderId}/capture`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  })
  if (!res.ok) return NextResponse.json({ error: 'Capture failed' }, { status: 400 })
  const data = await res.json()
  const unit = data?.purchase_units?.[0]
  const capture = unit?.payments?.captures?.[0]
  const paid = data?.status === 'COMPLETED' && unit?.reference_id === order.id && capture?.status === 'COMPLETED'
    && capture?.amount?.currency_code === order.currency && Number(capture?.amount?.value) >= order.total
  if (!paid) return NextResponse.json({ error: 'Payment was not completed' }, { status: 400 })
  await markPaid(order.id, paypalOrderId)
  return NextResponse.json({ success: true })
}
