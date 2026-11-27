import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { formatVnd } from '../../lib/format'
import { useOrder } from '../../lib/queries'
import type { UiBlock } from '../../shared/contracts'
import { ConfirmSheet } from '../sheets/ConfirmSheet'
import { StatusCard } from './StatusCard'

type ApprovalBlock = Extract<UiBlock, { kind: 'approval' }>

// Summary + total with "Review & pay" (DESIGN.md §4.3). It follows the order's real state, so once paid (here, or
// when an old conversation is reopened) it turns into the StatusCard.
export function ApprovalCard({ block }: { block: ApprovalBlock }) {
  const { t } = useTranslation()
  const order = useOrder(block.orderId)
  const [open, setOpen] = useState(false)

  if (order.data && order.data.status !== 'pending_approval')
    return <StatusCard orderId={block.orderId} status={order.data.status} />

  return (
    <section className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">🧾 {t('approval.title')}</h3>
        <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">
          {t('orders.status.pending_approval')}
        </span>
      </div>
      <p className="text-sm">{block.summary}</p>
      <p className="flex items-baseline justify-between">
        <span className="text-sm text-muted">{t('agent.total')}</span>
        <span className="text-xl font-bold tabular-nums">{formatVnd(block.total)}</span>
      </p>
      {block.withinCap ? (
        <p className="text-sm font-medium text-success">✓ {t('approval.withinCap')}</p>
      ) : (
        <p className="text-sm text-danger">
          <span className="font-semibold">⛔ {block.capReason ?? t('approval.overCap')}</span>{' '}
          <Link to="/settings#limits" className="font-semibold underline">
            {t('confirm.changeLimit')}
          </Link>
        </p>
      )}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="h-11 rounded-full bg-brand font-semibold text-white shadow-raised"
      >
        {t('approval.review')}
      </button>
      <ConfirmSheet open={open} onClose={() => setOpen(false)} orderId={block.orderId} />
    </section>
  )
}
