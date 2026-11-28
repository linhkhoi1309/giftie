import type { LedgerEntry, LedgerKind } from '../../src/shared/contracts'
import { ConditionFailed, TABLE_NAME, getItem, item, newId, pk, sk, transact, type TransactItem } from './db'
import { HttpError } from './http'

// Payment (PLAN.md §4.3, decided in B1.3): the default provider is the **demo wallet**, a PIN-confirmed debit
// with a ledger entry, because judges can't be expected to finish a MoMo sandbox card flow. MoMo sandbox comes in
// only as an optional "Top up with MoMo" that credits this same wallet. Everything that moves money goes through
// a PaymentProvider, so swapping the wallet for a real provider doesn't touch the order or fund code.

export interface Movement {
  userId: string
  amount: number // positive VND; the provider applies the sign
  kind: LedgerKind
  orderId?: string
  fundId?: string
  note?: string
  // Writes that must commit together with the money (order → paid, contribution → paid, …)
  with?: TransactItem[]
  // The balance the caller checked its rules (caps) against. Set it and the movement is tried once, failing with
  // ConditionFailed if the balance moved, so the caller re-checks instead of the provider retrying blindly.
  expectBalance?: number
}

export interface PaymentProvider {
  debit(m: Movement): Promise<LedgerEntry>
  credit(m: Movement): Promise<LedgerEntry>
}

export const insufficientFunds = () => new HttpError(409, 'insufficient_funds', 'Not enough money in the demo wallet')

// The transaction for one wallet movement: set the balance only if it is still what we read (optimistic lock, so
// two payments can't both spend the same money) and write the ledger entry with the resulting balanceAfter.
export function walletTransaction(
  m: Movement,
  balance: number,
  sign: 1 | -1,
  ledgerId: string,
  createdAt: string,
): { items: TransactItem[]; entry: LedgerEntry } {
  if (!Number.isInteger(m.amount) || m.amount <= 0) throw new Error(`invalid amount ${m.amount}`)
  const balanceAfter = balance + sign * m.amount
  const entry: LedgerEntry = {
    id: ledgerId,
    kind: m.kind,
    amount: sign * m.amount,
    balanceAfter,
    orderId: m.orderId,
    fundId: m.fundId,
    note: m.note,
    createdAt,
  }
  const items: TransactItem[] = [
    {
      Update: {
        TableName: TABLE_NAME,
        Key: { pk: pk.user(m.userId), sk: sk('PROFILE') },
        UpdateExpression: 'SET walletBalance = :after',
        ConditionExpression: 'walletBalance = :before',
        ExpressionAttributeValues: { ':before': balance, ':after': balanceAfter },
      },
    },
    {
      Put: {
        TableName: TABLE_NAME,
        Item: item({ pk: pk.user(m.userId), sk: sk('LEDGER', ledgerId) }, 'LEDGER', entry, m.userId),
        ConditionExpression: 'attribute_not_exists(pk)',
      },
    },
    ...(m.with ?? []),
  ]
  return { items, entry }
}

async function move(m: Movement, sign: 1 | -1): Promise<LedgerEntry> {
  const ledgerId = newId('l')
  // Retry when another write changed the balance between our read and the transaction
  const attempts = m.expectBalance === undefined ? 3 : 1
  for (let attempt = 0; attempt < attempts; attempt++) {
    let balance = m.expectBalance
    if (balance === undefined) {
      const profile = await getItem<{ walletBalance: number }>({ pk: pk.user(m.userId), sk: sk('PROFILE') })
      if (!profile) throw new HttpError(404, 'not_found', 'No wallet for this user')
      balance = profile.walletBalance
    }
    if (sign < 0 && balance < m.amount) throw insufficientFunds()
    const { items, entry } = walletTransaction(m, balance, sign, ledgerId, new Date().toISOString())
    try {
      await transact(items)
      return entry
    } catch (err) {
      // A failed `with` condition (e.g. the order is no longer pending) also lands here; the caller's own
      // re-check after the retries turns it into the right error
      if (!(err instanceof ConditionFailed) || m.expectBalance !== undefined) throw err
    }
  }
  throw new ConditionFailed('wallet changed during payment, or a linked write was rejected')
}

export const demoWallet: PaymentProvider = {
  debit: (m) => move(m, -1),
  credit: (m) => move(m, 1),
}

export const payments: PaymentProvider = demoWallet
