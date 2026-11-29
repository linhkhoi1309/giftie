import type { TFunction } from 'i18next'
import type { Order } from '../shared/contracts'
import { formatVnd } from './format'

// What an order is, in one line, for lists and headers. A card + money transfer has no items (PLAN.md §4.9), and a
// company bulk order is one e-gift for several employees (B4.10).
export function orderTitle(o: Pick<Order, 'type' | 'items' | 'transferAmount' | 'employeeIds'>, t: TFunction): string {
  if (o.type === 'transfer') return t('orders.transferTitle', { amount: formatVnd(o.transferAmount ?? 0) })
  const names = o.items.map((i) => i.name).join(', ')
  return o.employeeIds?.length ? t('orders.bulkTitle', { names, count: o.employeeIds.length }) : names
}

// The emoji next to an order: 🧧 money with a card, 👥 a group fund's purchase, 🏢 company gifts, 🎁 the rest
export const orderIcon = (o: Pick<Order, 'type' | 'employeeIds'>) =>
  o.type === 'transfer' ? '🧧' : o.type === 'group' ? '👥' : o.employeeIds?.length ? '🏢' : '🎁'
