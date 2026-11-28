import { describe, expect, it } from 'vitest'
import { walletTransaction } from './payment'

describe('walletTransaction', () => {
  const at = '2026-11-28T03:00:00.000Z'

  it('debits with an optimistic lock on the balance and a matching ledger entry', () => {
    const { items, entry } = walletTransaction(
      { userId: 'khoi', amount: 420_000, kind: 'gift_payment', orderId: 'ord-1', note: 'Bộ trà sen → Mẹ' },
      5_000_000,
      -1,
      'l-1',
      at,
    )
    expect(entry).toMatchObject({ amount: -420_000, balanceAfter: 4_580_000, kind: 'gift_payment', orderId: 'ord-1' })
    expect(items[0].Update?.ConditionExpression).toBe('walletBalance = :before')
    expect(items[0].Update?.ExpressionAttributeValues).toEqual({ ':before': 5_000_000, ':after': 4_580_000 })
    expect(items[1].Put?.Item).toMatchObject({ pk: 'USER#khoi', sk: 'LEDGER#l-1', model: 'LEDGER', amount: -420_000 })
  })

  it('credits, and carries the linked writes in the same transaction', () => {
    const linked = { Update: { TableName: 't', Key: { pk: 'x', sk: 'y' }, UpdateExpression: 'SET a = :a' } }
    const { items, entry } = walletTransaction(
      { userId: 'lan', amount: 100_000, kind: 'refund', fundId: 'fund-minh', with: [linked] },
      3_200_000,
      1,
      'l-2',
      at,
    )
    expect(entry.balanceAfter).toBe(3_300_000)
    expect(items).toHaveLength(3)
    expect(items[2]).toBe(linked)
  })

  it('rejects zero, negative and fractional amounts', () => {
    for (const amount of [0, -5, 10.5])
      expect(() => walletTransaction({ userId: 'u', amount, kind: 'topup' }, 0, 1, 'l', at)).toThrow()
  })
})
