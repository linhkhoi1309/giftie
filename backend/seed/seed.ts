import { addDays } from '../../src/lib/dates'
import type { LedgerEntry } from '../../src/shared/contracts'
import { userToday } from '../shared/clock'
import { batchWrite, gsi, item, pk, queryModel, queryPartition, sk, strip, type Keys } from '../shared/db'
import { deadlineJob, isOpen } from '../shared/funds'
import { jobPut, type Job } from '../shared/jobs'
import { deliveryJob } from '../shared/orders'
import { settlement } from '../shared/partners'
import { reminderJob } from '../shared/reminders'
import { catalog, seedOffers, seedPartners, shopId } from './catalog'
import { buildPersona, type Persona } from './personas'

// Writes seed data (PLAN.md §7). Idempotent: seeding a user deletes their partition (and their funds'
// partitions) and writes the persona again, so it doubles as "Reset demo data" (B4.3) and the nightly reset.

type Item = ReturnType<typeof item>

// Ledger rows in time order with a running balanceAfter; throws if they don't add up to the persona's balance
export function ledgerWithBalances(p: Persona): LedgerEntry[] {
  let balance = p.startingBalance
  const rows = [...p.ledger]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((r) => ({ ...r, balanceAfter: (balance += r.amount) }))
  if (balance !== p.profile.walletBalance)
    throw new Error(`seed: ${p.profile.id} ledger ends at ${balance}, profile says ${p.profile.walletBalance}`)
  return rows
}

// Every item for one user: their partition plus FUND#<id> partitions for funds they organise
export function personaItems(p: Persona): Item[] {
  const u = p.profile.id
  const own = (model: Parameters<typeof sk>[0], id: string, data: object, extra: Partial<Keys> = {}) =>
    item({ pk: pk.user(u), sk: sk(model, id), ...extra }, model, data, u)

  return [
    item({ pk: pk.user(u), sk: sk('PROFILE') }, 'PROFILE', p.profile, u),
    ...p.recipients.map((r) => own('RECIPIENT', r.id, r)),
    ...p.occasions.map((o) => own('OCCASION', o.id, o)),
    // Seed orders belong to the shop of their first item and sit in its queue (docs/PARTNERS.md). A delivered one was
    // settled on delivery, as live orders are (partners.ts settleOrder), so refunds on it show the after-delivery split;
    // that history counts as paid out before the shop's wallet started, so no shop ledger rows are written for it.
    ...p.orders.map((o) => {
      const product = catalog.find((x) => x.id === o.items[0]?.productId)
      const merchant = product?.merchant
      const partnerId = merchant ? shopId(merchant) : undefined
      const deliveredAt = o.statusHistory.findLast((h) => h.status === 'delivered')?.at ?? o.createdAt
      const settled =
        partnerId && o.status === 'delivered' && !o.settled
          ? (({ shopNet, commission }) => ({ settled: { shopNet, commission, at: deliveredAt } }))(
              settlement(o, undefined, product?.category ?? 'egift'),
            )
          : {}
      const withShop = partnerId ? { ...o, ...settled, partnerId, partnerName: merchant, autoFulfil: o.autoFulfil ?? true } : o
      return own('ORDER', o.id, withShop, partnerId ? { gsi1pk: gsi.shop(partnerId), gsi1sk: o.createdAt } : {})
    }),
    ...p.cards.map((c) => own('CARD', c.id, c, { gsi1pk: gsi.slug(c.publicSlug), gsi1sk: 'CARD' })),
    ...ledgerWithBalances(p).map((l) => own('LEDGER', l.id, l)),
    ...p.vouchers.map((v) => own('VOUCHER', v.id, v)),
    ...p.notifications.map((n) => own('NOTIF', n.id, n)),
    ...(p.employees ?? []).map((e) => own('EMPLOYEE', e.id, e)),
    ...p.funds.flatMap(({ fund, contributions, feed }) => [
      own('FUND', fund.id, fund, { gsi1pk: gsi.slug(fund.publicSlug), gsi1sk: 'FUND' }),
      ...contributions.map((c) => item({ pk: pk.fund(fund.id), sk: sk('CONTRIB', c.id) }, 'CONTRIB', c, u)),
      // FEED#<createdAt>#<id>: the key order is the feed order
      ...feed.map((f) => item({ pk: pk.fund(fund.id), sk: sk('FEED', `${f.createdAt}#${f.id}`) }, 'FEED', f, u)),
    ]),
  ]
}

// The worker's Jobs for a fresh persona: occasion reminders from tomorrow on (today's story already has its inbox
// items), deadlines of open pre-approved funds, and the courier steps of booked parcels
export function personaJobs(p: Persona, today: string, at: string): Item[] {
  const jobs: Job[] = [
    ...p.occasions.map((o) => reminderJob(o, addDays(today, 1), at)),
    ...p.funds.filter(({ fund }) => isOpen(fund) && fund.approvalAt).map(({ fund }) => deadlineJob(fund, at)),
    ...p.orders
      .filter((o) => o.status === 'scheduled' || o.status === 'out_for_delivery')
      .map((o) => deliveryJob(o, at)),
  ].filter((j): j is Job => !!j)
  return jobs.map((j) => jobPut(p.profile.id, j).Put!.Item as Item)
}

// Restores one demo user to their seeded state, keeping only their time-machine offset at 0. Any other
// (self-signed-up) user starts over as a fresh account under the given name; GET /me also uses this to open one.
export async function resetUser(userId: string, now = new Date(), name?: string): Promise<{ deleted: number; written: number }> {
  const today = userToday(0, now)
  const persona = buildPersona(userId, today, now, name)
  const puts = [...personaItems(persona), ...personaJobs(persona, today, now.toISOString())]

  const existing = await queryPartition(pk.user(userId))
  const fundIds = new Set([
    ...(await queryModel<{ id: string }>(pk.user(userId), 'FUND')).map((f) => f.id),
    ...persona.funds.map((f) => f.fund.id),
  ])
  const fundItems = (await Promise.all([...fundIds].map((id) => queryPartition(pk.fund(id))))).flat()

  // Don't delete what we're about to rewrite: a delete and a put of one key can't share a batch
  const keep = new Set(puts.map((i) => `${i.pk}|${i.sk}`))
  // The user's own PIN survives a reset: it's theirs, not demo data
  const deletes = [...existing, ...fundItems].filter((i) => !keep.has(`${i.pk}|${i.sk}`) && i.sk !== sk('PIN'))
  await batchWrite([], deletes)
  await batchWrite(puts)
  return { deleted: deletes.length, written: puts.length }
}

// The shared catalog under pk CATALOG, the seed shops and their members under pk PARTNERS, and the seed offers.
// Seed products no longer in the seed are removed; products and offers created by shops and admins are kept, and
// a seed shop keeps its wallet balance and the settings its owner changed.
export async function seedCatalog(now = new Date()): Promise<{ deleted: number; written: number }> {
  const existing = await queryPartition(pk.catalog)
  const shops = await queryPartition(pk.partners)
  const { partners, members } = seedPartners(now.toISOString())
  const puts = [
    ...catalog.map((p) => item({ pk: pk.catalog, sk: sk('PRODUCT', p.id) }, 'PRODUCT', p)),
    ...seedOffers(now).map((o) => {
      const was = existing.find((i) => i.sk === sk('OFFER', o.id))
      return item({ pk: pk.catalog, sk: sk('OFFER', o.id) }, 'OFFER', was ? { ...o, usedCount: was.usedCount, discountGiven: was.discountGiven } : o)
    }),
    ...partners.map((p) => {
      const was = shops.find((i) => i.sk === sk('PARTNER', p.id))
      return item({ pk: pk.partners, sk: sk('PARTNER', p.id) }, 'PARTNER', was ? { ...p, ...strip(was), createdAt: was.createdAt ?? p.createdAt } : p)
    }),
    ...members.map((m) => item({ pk: pk.partners, sk: sk('MEMBER', m.userId) }, 'MEMBER', m)),
  ]
  const keep = new Set(puts.map((i) => i.sk))
  const stale = existing.filter((i) => i.model === 'PRODUCT' && i.seed === true && !keep.has(i.sk))
  await batchWrite([], stale)
  await batchWrite(puts)
  return { deleted: stale.length, written: puts.length }
}
