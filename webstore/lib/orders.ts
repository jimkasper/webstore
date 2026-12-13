import { prisma } from '@/lib/prisma'
import { sendEmail, orderConfirmationHtml, downloadLinkHtml, licenseKeyHtml, inventoryAlertHtml } from '@/lib/email'
import { v4 as uuidv4 } from 'uuid'

// Orders are priced here, on the server, from the database. The browser only
// says which products and how many; it never sets prices, totals or status.
// An order starts PENDING and becomes PAID only through markPaid(), which the
// payment providers' verified callbacks call.

export type CartLine = { productId: string; variantId?: string | null; quantity: number }

const round2 = (n: number) => Math.round(n * 100) / 100

export async function priceCart(lines: CartLine[], discountCode?: string | null) {
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 100) throw new Error('Cart is empty or too large')
  const items: { productId: string; variantId: string | null; name: string; price: number; quantity: number }[] = []
  for (const l of lines) {
    const quantity = Math.floor(Number(l.quantity))
    if (!l?.productId || !Number.isFinite(quantity) || quantity < 1 || quantity > 1000) throw new Error('Invalid cart line')
    const product = await prisma.product.findFirst({ where: { id: String(l.productId), active: true } })
    if (!product) throw new Error('A product in your cart is no longer available')
    let price = product.basePrice
    let name = product.name
    let variantId: string | null = null
    if (l.variantId) {
      const variant = await prisma.productVariant.findFirst({ where: { id: String(l.variantId), productId: product.id } })
      if (!variant) throw new Error('A product option in your cart is no longer available')
      price = variant.price
      name = `${product.name} — ${variant.name}`
      variantId = variant.id
    }
    items.push({ productId: product.id, variantId, name, price, quantity })
  }
  const subtotal = round2(items.reduce((s, i) => s + i.price * i.quantity, 0))

  let discountCodeId: string | null = null
  let discount = 0
  if (discountCode) {
    const d = await prisma.discountCode.findUnique({ where: { code: String(discountCode) } })
    const usable = d && d.active && (!d.expiresAt || d.expiresAt > new Date()) && (d.usageLimit === null || d.usageCount < d.usageLimit)
    if (usable) {
      discountCodeId = d.id
      discount = round2(Math.min(subtotal, d.type === 'FLAT' ? d.value : (subtotal * d.value) / 100))
    }
  }
  return { items, subtotal, discount, discountCodeId }
}

// Marks a PENDING order PAID and fulfils it, once. Safe to call repeatedly
// (webhooks retry): only the call that flips the status does the work.
export async function markPaid(orderId: string, paymentRef?: string) {
  const flipped = await prisma.order.updateMany({
    where: { id: orderId, status: 'PENDING' },
    data: { status: 'PAID', ...(paymentRef ? { paymentRef } : {}) },
  })
  if (flipped.count === 0) return false

  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { product: true } }, affiliate: true } })

  if (order.discountCodeId) {
    await prisma.discountCode.update({ where: { id: order.discountCodeId }, data: { usageCount: { increment: 1 } } })
  }
  if (order.affiliate) {
    await prisma.affiliate.update({ where: { id: order.affiliate.id }, data: { earnings: { increment: order.total * order.affiliate.commissionPct / 100 } } })
  }

  for (const item of order.items) {
    if (item.product.type === 'DIGITAL') {
      const token = await prisma.downloadToken.create({
        data: { orderItemId: item.id, variantId: item.variantId, expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000), usesRemaining: 5 },
      })
      await sendEmail(order.customerEmail, `Your download: ${item.name}`, downloadLinkHtml(item.name, `${process.env.STORE_BASE_URL}/download/${token.token}`))
      const licKey = await prisma.licenseKey.create({ data: { orderItemId: item.id, variantId: item.variantId, key: uuidv4().toUpperCase() } })
      await sendEmail(order.customerEmail, `License key: ${item.name}`, licenseKeyHtml(item.name, licKey.key))
    }
    if (item.variantId) {
      const variant = await prisma.productVariant.update({ where: { id: item.variantId }, data: { stock: { decrement: item.quantity } }, select: { stock: true, name: true, product: { select: { name: true } } } })
      const threshold = Number(process.env.INVENTORY_ALERT_THRESHOLD ?? 5)
      if (variant.stock <= threshold && process.env.ADMIN_EMAIL) {
        await sendEmail(process.env.ADMIN_EMAIL, `Low inventory: ${variant.product.name}`, inventoryAlertHtml(`${variant.product.name} — ${variant.name}`, variant.stock))
      }
    }
  }

  const number = order.id.slice(-8).toUpperCase()
  const viewUrl = `${process.env.STORE_BASE_URL}/account?order=${encodeURIComponent(order.id)}&email=${encodeURIComponent(order.customerEmail)}`
  await sendEmail(order.customerEmail, `Order confirmed #${number}`,
    orderConfirmationHtml(number, order.items.map(i => ({ name: i.name, quantity: i.quantity, price: i.price })), order.total)
    + `<p>Order code: ${order.id}<br><a href="${viewUrl}">View your order</a></p>`)
  if (process.env.ADMIN_EMAIL) {
    await sendEmail(process.env.ADMIN_EMAIL, `New order #${number} — $${order.total.toFixed(2)}`, `<p>New paid order #${number} for $${order.total.toFixed(2)}</p>`)
  }
  return true
}

export async function pendingOrder(orderId: unknown) {
  if (typeof orderId !== 'string' || !orderId) return null
  return prisma.order.findFirst({ where: { id: orderId, status: 'PENDING' } })
}
