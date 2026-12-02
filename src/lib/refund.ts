import type { Order } from '../shared/contracts'

export type RefundPayer = 'shop' | 'giftie'

type Refundable = Pick<Order, 'total' | 'settled' | 'refundedAmount' | 'refundedByShop'>

export const refundLeft = (o: Pick<Order, 'total' | 'refundedAmount'>) => o.total - (o.refundedAmount ?? 0)

// Who gives a refund back (docs/PARTNERS.md §9.6). Before delivery the shop hasn't been paid, so it all comes out of
// the money Giftie holds. After delivery the shop gives back its share in proportion to what it was paid for the
// order, and Giftie returns its commission on the rest; an admin can decide Giftie pays it all instead (its fault,
// or a goodwill gesture). Counted on the running total, so several partial refunds add up to exactly the shop's
// share. When Giftie's own vouchers paid the shop more than the user did, a full refund returns that too, so
// Giftie's part can be below zero.
export function refundSplit(order: Refundable, amount: number, payer: RefundPayer = 'shop'): { shop: number; giftie: number } {
  if (!order.settled || payer === 'giftie' || order.total <= 0) return { shop: 0, giftie: amount }
  const after = Math.min((order.refundedAmount ?? 0) + amount, order.total)
  const owed = Math.round((order.settled.shopNet * after) / order.total)
  const shop = Math.max(0, owed - (order.refundedByShop ?? 0))
  return { shop, giftie: amount - shop }
}
