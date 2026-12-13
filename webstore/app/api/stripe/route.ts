import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { pendingOrder, markPaid } from '@/lib/orders'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? '', { apiVersion: '2025-02-24.acacia' })

// Starts a payment for a PENDING order. The amount comes from the order.
export async function POST(req: NextRequest) {
  const { orderId } = await req.json().catch(() => ({}))
  const order = await pendingOrder(orderId)
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  const paymentIntent = await stripe.paymentIntents.create(
    { amount: Math.round(order.total * 100), currency: order.currency.toLowerCase(), metadata: { orderId: order.id } },
    { idempotencyKey: `order-${order.id}` },
  )
  return NextResponse.json({ clientSecret: paymentIntent.client_secret })
}

// Stripe's signed webhook is the only thing that marks a card order paid.
export async function PUT(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 })
  const body = await req.text()
  const sig = req.headers.get('stripe-signature') ?? ''
  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, secret)
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }
  if (event.type === 'payment_intent.succeeded') {
    const pi = event.data.object as Stripe.PaymentIntent
    const order = await pendingOrder(pi.metadata?.orderId)
    if (order && pi.amount_received >= Math.round(order.total * 100)) await markPaid(order.id, pi.id)
  }
  return NextResponse.json({ received: true })
}
