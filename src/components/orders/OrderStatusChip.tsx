import { useTranslation } from 'react-i18next'
import type { OrderStatus } from '../../shared/contracts'

const tone: Record<OrderStatus, string> = {
  pending_approval: 'bg-warning-soft text-warning',
  paid: 'bg-brand-soft text-brand',
  scheduled: 'bg-brand-soft text-brand',
  out_for_delivery: 'bg-brand-soft text-brand',
  delivered: 'bg-success-soft text-success',
  failed: 'bg-danger-soft text-danger',
  refunded: 'bg-canvas text-muted',
  cancelled: 'bg-canvas text-muted',
}

export function OrderStatusChip({ status }: { status: OrderStatus }) {
  const { t } = useTranslation()
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone[status]}`}>
      {t(`orders.status.${status}`)}
    </span>
  )
}
