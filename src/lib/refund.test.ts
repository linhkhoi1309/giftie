import { describe, expect, it } from 'vitest'
import { refundLeft, refundSplit } from './refund'

// Your Hoa Mộc Lan order after the funder fix: paid 621.000₫, shop share 566.480₫, commission 74.520₫
const delivered = { total: 621_000, settled: { shopNet: 566_480, commission: 74_520, at: '' } }

describe('who gives a refund back', () => {
  it('takes nothing from a shop that was not paid yet (before delivery)', () => {
    expect(refundSplit({ total: 621_000 }, 621_000)).toEqual({ shop: 0, giftie: 621_000 })
  })

  it('takes back the whole shop share on a full refund after delivery; Giftie returns its commission', () => {
    expect(refundSplit(delivered, 621_000)).toEqual({ shop: 566_480, giftie: 54_520 })
  })

  it('splits a partial refund in proportion, not all from the shop', () => {
    expect(refundSplit(delivered, 100_000)).toEqual({ shop: 91_221, giftie: 8_779 })
  })

  it('adds partial refunds up to exactly the shop share', () => {
    const first = refundSplit(delivered, 100_000)
    const after = { ...delivered, refundedAmount: 100_000, refundedByShop: first.shop }
    const second = refundSplit(after, refundLeft(after))
    expect(first.shop + second.shop).toBe(566_480)
    expect(first.shop + first.giftie + second.shop + second.giftie).toBe(621_000)
  })

  it('lets Giftie pay it all when an admin decides so', () => {
    expect(refundSplit(delivered, 621_000, 'giftie')).toEqual({ shop: 0, giftie: 621_000 })
  })

  it('returns Giftie its voucher subsidy when the shop was paid more than the user paid', () => {
    // A 100k Giftie voucher on a 300k item: user paid 200k, the shop got 264k (300k − 12%)
    const subsidised = { total: 200_000, settled: { shopNet: 264_000, commission: 36_000, at: '' } }
    expect(refundSplit(subsidised, 200_000)).toEqual({ shop: 264_000, giftie: -64_000 })
  })
})
