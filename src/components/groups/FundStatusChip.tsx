import { useTranslation } from 'react-i18next'
import type { FundStatus } from '../../shared/contracts'

const tone: Record<FundStatus, string> = {
  collecting: 'bg-brand-soft text-brand',
  extended: 'bg-brand-soft text-brand',
  reached: 'bg-success-soft text-success',
  ordered: 'bg-success-soft text-success',
  downgraded: 'bg-success-soft text-success',
  deadline_missed: 'bg-danger-soft text-danger',
  refunded: 'bg-canvas text-muted',
}

export function FundStatusChip({ status, overdue }: { status: FundStatus; overdue?: boolean }) {
  const { t } = useTranslation()
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${
        overdue ? 'bg-warning-soft text-warning' : tone[status]
      }`}
    >
      {overdue ? t('groups.overdue') : t(`groups.status.${status}`)}
    </span>
  )
}
