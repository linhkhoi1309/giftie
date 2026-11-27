import { useTranslation } from 'react-i18next'
import { formatVnd, formatVndShort } from '../../lib/format'

// Progress bar + "1,2tr / 2tr · 6/10 người". `size="lg"` on the fund detail and the public contribute page.
export function FundProgress({
  collected,
  target,
  paid,
  members,
  size = 'md',
}: {
  collected: number
  target: number
  paid?: number
  members?: number
  size?: 'md' | 'lg'
}) {
  const { t } = useTranslation()
  const pct = target ? Math.min(100, Math.round((collected / target) * 100)) : 0
  const done = pct >= 100
  return (
    <div className="flex flex-col gap-1.5">
      <div
        className={`overflow-hidden rounded-full bg-brand-soft ${size === 'lg' ? 'h-3' : 'h-2'}`}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-700 ease-out ${done ? 'bg-success' : 'bg-brand'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className={`flex justify-between gap-2 ${size === 'lg' ? 'text-sm' : 'text-xs'} text-muted`}>
        <span className="tabular-nums">
          <span className={`font-semibold ${done ? 'text-success' : 'text-ink'}`}>
            {size === 'lg' ? formatVnd(collected) : formatVndShort(collected)}
          </span>{' '}
          / {size === 'lg' ? formatVnd(target) : formatVndShort(target)} · {pct}%
        </span>
        {members !== undefined && paid !== undefined && (
          <span className="shrink-0">{t('groups.paidOf', { paid, members })}</span>
        )}
      </p>
    </div>
  )
}
