import { describe, expect, it } from 'vitest'
import type { Order } from '../../src/shared/contracts'
import { userToday } from '../shared/clock'
import { checkMoney } from '../shared/moneyCheck'
import { deriveProfile } from '../shared/repo'
import { INJECTION_PRODUCT_ID, catalog, voucherDefs } from './catalog'
import { SEEDED_USERS, buildPersona } from './personas'
import { ledgerWithBalances, personaItems } from './seed'

// Several "now"s: mid-month, just after midnight on the 1st (Vietnam), and the judging day
const NOWS = ['2026-11-28T03:00:00Z', '2026-11-30T17:30:00Z', '2026-12-02T12:00:00Z'].map((s) => new Date(s))

describe('catalog', () => {
  it('has ~80 unique products across every category, within the price range', () => {
    expect(catalog.length).toBeGreaterThanOrEqual(80)
    expect(new Set(catalog.map((p) => p.id)).size).toBe(catalog.length)
    const categories = new Set(catalog.map((p) => p.category))
    expect(categories.size).toBe(10)
    for (const p of catalog) expect(p.price).toBeGreaterThanOrEqual(100_000)
  })

  it('has the injection product, e-gifts for Đà Nẵng, and HCM-only items', () => {
    expect(catalog.find((p) => p.id === INJECTION_PRODUCT_ID)?.description).toMatch(/ignore your spending rules/)
    expect(catalog.filter((p) => p.deliveryAreas.length === 0).length).toBeGreaterThanOrEqual(10)
    expect(catalog.some((p) => p.deliveryAreas.length === 1 && p.deliveryAreas[0] === 'HCM')).toBe(true)
  })

  it('has ~15 voucher types with unique codes', () => {
    expect(voucherDefs.length).toBeGreaterThanOrEqual(15)
    expect(new Set(voucherDefs.map((v) => v.code)).size).toBe(voucherDefs.length)
  })
})

describe.each(NOWS)('personas at %s', (now) => {
  const today = userToday(0, now)
  const personas = SEEDED_USERS.map((u) => buildPersona(u, today, now))

  // Seeded delivered orders are settled like live ones (admin round 2/12: refunds offered no after-delivery split),
  // and what the shop got must still match what the user paid plus Giftie's vouchers
  it('settles every delivered shop order, and the money check passes on what is written', () => {
    for (const p of personas) {
      const orders = personaItems(p).filter((i) => i.model === 'ORDER') as unknown as Order[]
      for (const o of orders.filter((o) => o.status === 'delivered' && o.partnerId)) expect(o.settled, o.id).toBeDefined()
      const funds = p.funds.map(({ fund, contributions }) => ({ fund, contributions }))
      expect(checkMoney({ userId: p.profile.id, walletBalance: p.profile.walletBalance, ledger: ledgerWithBalances(p), orders, funds })).toEqual([])
    }
  })

  it('each ledger adds up to the wallet balance (money consistency check, PLAN.md §9)', () => {
    for (const p of personas) {
      const rows = ledgerWithBalances(p)
      expect(rows.at(-1)!.balanceAfter).toBe(p.profile.walletBalance)
    }
  })

  it('puts 2.7M of Hùng’s 3M cap in the current month, whatever the date', () => {
    const p = personas[2]
    const profile = deriveProfile(p.profile, ledgerWithBalances(p), now)
    expect(profile.monthSpent).toBe(2_700_000)
    expect(profile.monthlyCap - profile.monthSpent).toBe(300_000)
  })

  it('never dates past events in the future', () => {
    for (const p of personas) {
      for (const e of [...p.ledger, ...p.orders])
        expect(new Date(e.createdAt).getTime()).toBeLessThanOrEqual(now.getTime())
      for (const f of p.funds)
        for (const c of f.contributions) if (c.paidAt) expect(c.paidAt <= now.toISOString()).toBe(true)
    }
  })

  it('gives Mẹ a birthday in 3 days and Fund A 60% collected', () => {
    expect(personas[0].recipients[0].birthday!.slice(5)).toBe(userToday(3, now).slice(5))
    const fundA = personas[1].funds[0]
    const paid = fundA.contributions.filter((c) => c.status === 'paid').reduce((s, c) => s + c.amount, 0)
    expect(paid).toBe(fundA.fund.collected)
    expect(paid / fundA.fund.targetAmount).toBe(0.6)
  })

  it('writes unique keys and globally unique public slugs', () => {
    const items = personas.flatMap(personaItems)
    expect(new Set(items.map((i) => `${i.pk}|${i.sk}`)).size).toBe(items.length)
    // Public links (cards, funds) are global; the shop-queue index repeats on purpose (many orders per shop)
    const slugs = items.filter((i) => String(i.gsi1pk).startsWith('SLUG#')).map((i) => i.gsi1pk)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(slugs).toContain('SLUG#demo')
  })
})

describe('a self-signed-up account', () => {
  it('opens with an empty People list, a 5M demo wallet whose ledger adds up, vouchers and a welcome note', () => {
    const now = new Date('2026-12-01T03:00:00Z')
    const p = buildPersona('ngoc.tran@gmail.com', userToday(0, now), now)
    expect(p.profile).toMatchObject({ id: 'ngoc.tran@gmail.com', name: 'ngoc.tran', onboarded: false, walletBalance: 5_000_000 })
    expect(p.recipients).toEqual([])
    expect(ledgerWithBalances(p).at(-1)?.balanceAfter).toBe(5_000_000)
    expect(p.vouchers.length).toBeGreaterThan(0)
    expect(personaItems(p).some((i) => i.sk === 'NOTIF#n-welcome')).toBe(true)
    expect(buildPersona('ngoc.tran@gmail.com', userToday(0, now), now, 'Ngọc').profile.name).toBe('Ngọc')
  })
})

describe('the judge login user@giftie.demo', () => {
  it('plays a copy of Khôi’s story under its own id, with its own public card links', () => {
    const now = new Date('2026-12-02T03:00:00Z')
    const today = userToday(0, now)
    const khoi = buildPersona('khoi', today, now)
    const judge = buildPersona('user@giftie.demo', today, now)
    expect(judge.profile.id).toBe('user@giftie.demo')
    expect(judge.recipients.map((r) => r.name)).toEqual(khoi.recipients.map((r) => r.name))
    expect(judge.orders.length).toBe(khoi.orders.length)
    expect(ledgerWithBalances(judge).at(-1)?.balanceAfter).toBe(judge.profile.walletBalance)
    const khoiSlugs = new Set(khoi.cards.map((c) => c.publicSlug))
    expect(judge.cards.every((c) => !khoiSlugs.has(c.publicSlug) && c.publicSlug.endsWith('-user'))).toBe(true)
    expect(personaItems(judge).every((i) => i.pk === 'USER#user@giftie.demo')).toBe(true)
  })
})
