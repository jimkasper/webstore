import { NextRequest, NextResponse } from 'next/server'
import { quoteRates } from '@/lib/shipping/quote'

// The parcel is fixed server-side: the same quote is re-run when the order is
// placed, so the price charged is the carrier's, not one the browser sent.
export async function POST(req: NextRequest) {
  const { toAddress } = await req.json()
  const rates = await quoteRates(toAddress)
  return NextResponse.json(rates)
}
