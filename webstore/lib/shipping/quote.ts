import { getRates, type Address, type Rate } from '@/lib/shipping'

export const FROM_ADDRESS: Address = {
  name: 'WebStore Fulfillment',
  street1: process.env.STORE_FROM_ADDRESS_STREET ?? '123 Main St',
  city: process.env.STORE_FROM_ADDRESS_CITY ?? 'Chicago',
  state: process.env.STORE_FROM_ADDRESS_STATE ?? 'IL',
  zip: process.env.STORE_FROM_ADDRESS_ZIP ?? '60601',
  country: 'US',
}

const DEFAULT_PARCEL = { length: 10, width: 8, height: 4, weight: 16 }

export function quoteRates(toAddress: Address): Promise<Rate[]> {
  return getRates({ fromAddress: FROM_ADDRESS, toAddress, parcel: DEFAULT_PARCEL })
}
