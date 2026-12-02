import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api'
import { formatVnd } from '../../lib/format'
import { useOrder } from '../../lib/queries'
import type { UiBlock } from '../../shared/contracts'
import { ConfirmSheet } from '../sheets/ConfirmSheet'
import { StatusCard } from './StatusCard'

type ApprovalBlock = Extract<UiBlock, { kind: 'approval' }>

// Summary + total with "Review & pay" (DESIGN.md §4.3). It follows the order's real state, so once paid or cancelled
// (here, on Order detail, or when an old conversation is reopened) it turns into the StatusCard.
export function ApprovalCard({ block }: { block: ApprovalBlock }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const order = useOrder(block.orderId)
  const [open, setOpen] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const cancel = useMutation({
    mutationFn: () => api('POST /orders/:id/cancel', { params: { id: block.orderId } }),
    onSuccess: (cancelled) => {
      queryClient.setQueryData(['orders', block.orderId], (old: typeof order.data) =>
        old ? { ...old, ...cancelled } : cancelled,
      )
      void queryClient.invalidateQueries({ queryKey: ['orders'], exact: true })
      void queryClient.invalidateQueries({ queryKey: ['recipients'] })
    },
  })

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
      {confirmCancel ? (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate()}
            className="h-10 flex-1 rounded-full bg-danger text-sm font-semibold text-white disabled:opacity-50"
          >
            {cancel.isPending ? t('approval.cancelling') : t('approval.confirmCancel')}
          </button>
          <button
            type="button"
            disabled={cancel.isPending}
            onClick={() => setConfirmCancel(false)}
            className="h-10 rounded-full border border-line px-4 text-sm font-semibold"
          >
            {t('settings.cancel')}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmCancel(true)}
          className="tap justify-center rounded-full text-sm font-semibold text-muted hover:text-danger"
        >
          {t('approval.cancel')}
        </button>
      )}
      <ConfirmSheet open={open} onClose={() => setOpen(false)} orderId={block.orderId} />
    </section>
  )
}
