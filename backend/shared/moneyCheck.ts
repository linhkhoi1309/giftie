import type { Contribution, GroupFund, LedgerEntry, Order } from '../../src/shared/contracts'

// Money consistency check (PLAN.md §9, B4.12): run against live data before judging and after the smoke tests
// (infra/check-money.sh). Pure, so it's unit-tested on the seed. Rules:
// - the ledger is a chain: each balanceAfter = the previous one + amount, and the last one is the wallet balance
// - every paid wallet order (gift, transfer) has exactly one debit for its total, and no debit points at an order
//   that wasn't paid
// - a fund's collected amount is what its contributions paid; a finished fund either has its group order or has
//   refunded everyone; refunds never give back more than was paid

export interface UserMoney {
  userId: string
  walletBalance: number
  ledger: LedgerEntry[]
  orders: Order[]
  funds: { fund: GroupFund; contributions: Contribution[] }[]
}

// Orders that were paid (a failed or refunded one keeps its payment; the refund is a separate credit)
const PAID = ['paid', 'scheduled', 'out_for_delivery', 'delivered', 'failed', 'refunded']

export function checkMoney(u: UserMoney): string[] {
  const problems: string[] = []
  const p = (s: string) => problems.push(`${u.userId}: ${s}`)

  const chain = [...u.ledger].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  for (let i = 1; i < chain.length; i++)
    if (chain[i].balanceAfter !== chain[i - 1].balanceAfter + chain[i].amount)
      p(`ledger ${chain[i].id}: balanceAfter ${chain[i].balanceAfter} ≠ ${chain[i - 1].balanceAfter} + ${chain[i].amount}`)
  if (chain.length && chain.at(-1)!.balanceAfter !== u.walletBalance)
    p(`wallet ${u.walletBalance} ≠ last ledger balance ${chain.at(-1)!.balanceAfter}`)

  for (const o of u.orders) {
    const debits = u.ledger.filter((l) => l.orderId === o.id && l.amount < 0)
    const paid = PAID.includes(o.status)
    if (o.type === 'group') {
      if (debits.length) p(`group order ${o.id} was charged to the wallet`)
      continue
    }
    if (paid && debits.length !== 1) p(`order ${o.id} (${o.status}) has ${debits.length} debits`)
    if (paid && debits.length === 1 && -debits[0].amount !== o.total) p(`order ${o.id}: debit ${-debits[0].amount} ≠ total ${o.total}`)
    if (!paid && debits.length) p(`order ${o.id} is ${o.status} but was charged`)
    // A shop was paid for it (docs/PARTNERS.md §9.6): user paid + Giftie-funded discounts = shop share + commission
    if (o.settled) {
      const giftie = (o.voucherDiscounts ?? []).filter((d) => d.funder === 'giftie').reduce((s, d) => s + d.amount, 0)
      if (o.settled.shopNet + o.settled.commission !== o.total + giftie)
        p(`order ${o.id}: shop ${o.settled.shopNet} + commission ${o.settled.commission} ≠ paid ${o.total} + Giftie vouchers ${giftie}`)
    }
    const refunds = u.ledger.filter((l) => l.orderId === o.id && l.kind === 'refund').reduce((s, l) => s + l.amount, 0)
    if (refunds > o.total) p(`order ${o.id}: refunded ${refunds} > paid ${o.total}`)
    if ((o.refundedAmount ?? 0) !== refunds) p(`order ${o.id}: refundedAmount ${o.refundedAmount ?? 0} ≠ refund credits ${refunds}`)
    // The shop gives back only from what it was paid, and never more than its share of what came back
    const byShop = o.refundedByShop ?? 0
    if (byShop && !o.settled) p(`order ${o.id}: the shop gave back ${byShop} but was never paid`)
    if (o.settled && byShop > o.settled.shopNet) p(`order ${o.id}: the shop gave back ${byShop} > its share ${o.settled.shopNet}`)
  }
  for (const l of u.ledger)
    if (l.orderId && l.amount < 0 && !u.orders.some((o) => o.id === l.orderId)) p(`ledger ${l.id} charges missing order ${l.orderId}`)

  for (const { fund: f, contributions } of u.funds) {
    const paidIn = contributions.filter((c) => c.status !== 'unpaid').reduce((s, c) => s + c.amount, 0)
    if (paidIn !== f.collected) p(`fund ${f.id}: collected ${f.collected} ≠ contributions ${paidIn}`)
    const back = contributions.reduce((s, c) => s + (c.refundedAmount ?? 0), 0)
    if (back > f.collected) p(`fund ${f.id}: refunded ${back} > collected ${f.collected}`)
    for (const c of contributions)
      if ((c.refundedAmount ?? 0) > c.amount) p(`fund ${f.id}: ${c.name} got back ${c.refundedAmount} > paid ${c.amount}`)
    if (f.status === 'ordered' || f.status === 'downgraded') {
      const order = u.orders.find((o) => o.id === f.orderId)
      if (!order || order.type !== 'group' || order.groupFundId !== f.id) p(`fund ${f.id} is ${f.status} without its group order`)
      else if (order.total + back > f.collected) p(`fund ${f.id}: order ${order.total} + refunds ${back} > collected ${f.collected}`)
    }
    if (f.status === 'refunded') {
      const notBack = contributions.filter((c) => c.status === 'paid')
      if (notBack.length) p(`fund ${f.id} is refunded but ${notBack.map((c) => c.name).join(', ')} still show paid`)
      if (back !== f.collected) p(`fund ${f.id}: refunded ${back} of ${f.collected}`)
    }
  }
  return problems
}
