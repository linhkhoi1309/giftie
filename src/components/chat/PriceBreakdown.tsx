import { useTranslation } from 'react-i18next'
import { formatVnd } from '../../lib/format'
import type { PriceLine } from '../../shared/contracts'

// Subtotal, each voucher, shipping, total and "You save X₫" (DESIGN.md §4.3). Amounts are server-computed.
export function PriceBreakdown({ lines, total, saved }: { lines: PriceLine[]; total: number; saved: number }) {
  const { t } = useTranslation()
  return (
    <section className="rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
      <ul className="flex flex-col gap-1.5 text-sm">
        {lines.map((line, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span className={line.voucherId ? 'text-success' : 'text-ink/80'}>{line.label}</span>
            <span className={`shrink-0 tabular-nums ${line.amount < 0 ? 'text-success' : ''}`}>{formatVnd(line.amount)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex justify-between border-t border-line pt-3 text-base font-bold">
        <span>{t('agent.total')}</span>
        <span className="tabular-nums">{formatVnd(total)}</span>
      </div>
      {saved > 0 && (
        <p className="mt-2 rounded-lg bg-success-soft px-3 py-1.5 text-center text-sm font-medium text-success">
          {t('agent.saved', { amount: formatVnd(saved) })}
        </p>
      )}
    </section>
  )
}
