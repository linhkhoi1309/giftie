import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Avatar, EmptyState, ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { daysBetween, formatShortDate, nextOccurrence } from '../lib/dates'
import { formatVnd } from '../lib/format'
import { agentLink } from '../lib/links'
import { useEmployees, useMe, useOrders } from '../lib/queries'
import type { Employee, Order } from '../shared/contracts'

const WINDOW_DAYS = 30

type Row = Employee & { next: string; daysLeft: number; status?: 'gifted' | 'pending' }

// An employee's gift status from the company's bulk orders (B4.10): one this year, paid or waiting for the PIN
function giftStatus(orders: Order[], employeeId: string, year: string): Row['status'] {
  const mine = orders.filter((o) => o.employeeIds?.includes(employeeId) && o.createdAt.startsWith(year) && o.status !== 'cancelled')
  if (mine.some((o) => o.status !== 'pending_approval')) return 'gifted'
  return mine.length ? 'pending' : undefined
}

// B2B team dashboard (DESIGN.md §4.14, K4.13): employees with their next birthday and the policy budget. Birthdays
// in the next 30 days that haven't been gifted are pre-selected; "Plan gifts" hands the selection to the agent,
// which picks one e-gift within the policy and asks for one approval for everyone (bulk_order).
export default function TeamPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const me = useMe()
  const employees = useEmployees()
  const orders = useOrders()
  const [showAll, setShowAll] = useState(false)
  const [picked, setPicked] = useState<Set<string> | null>(null) // null until the user changes the default

  const rows = useMemo<Row[]>(() => {
    if (!me.data || !employees.data) return []
    const today = me.data.today
    return employees.data
      .map((e) => {
        const next = nextOccurrence(e.birthday, today, true)
        return { ...e, next, daysLeft: daysBetween(today, next), status: giftStatus(orders.data ?? [], e.id, today.slice(0, 4)) }
      })
      .sort((a, b) => a.daysLeft - b.daysLeft)
  }, [me.data, employees.data, orders.data])

  const soon = rows.filter((r) => r.daysLeft <= WINDOW_DAYS)
  const defaultPick = new Set(soon.filter((r) => !r.status).map((r) => r.id))
  const selected = picked ?? defaultPick
  const shown = showAll ? rows : soon

  if (employees.isPending || me.isPending) return <Shell><SkeletonList rows={5} /></Shell>
  if (employees.isError || me.isError)
    return <Shell><ErrorState onRetry={() => void Promise.all([employees.refetch(), me.refetch()])} /></Shell>
  if (!rows.length) return <Shell><EmptyState icon="🏢" title={t('team.empty')} /></Shell>

  const policy = Math.max(...rows.map((r) => r.policyBudget))
  const chosen = rows.filter((r) => selected.has(r.id))

  function toggle(id: string) {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }

  function plan() {
    const budget = Math.min(...chosen.map((r) => r.policyBudget))
    navigate(agentLink({ q: t('team.prompt', { names: chosen.map((r) => r.name).join(', '), budget: formatVnd(budget) }) }))
  }

  return (
    <Shell>
      <div className="flex flex-col gap-4 p-4 pb-28">
        <section className="grid grid-cols-3 gap-2 rounded-[var(--radius-card)] bg-surface p-4 text-center shadow-card">
          <Stat value={String(rows.length)} label={t('team.people')} />
          <Stat value={String(soon.length)} label={t('team.soon', { days: WINDOW_DAYS })} />
          <Stat value={formatVnd(policy)} label={t('team.policy')} />
        </section>

        <div className="flex gap-2" role="tablist">
          {[false, true].map((all) => (
            <button
              key={String(all)}
              type="button"
              role="tab"
              aria-selected={showAll === all}
              onClick={() => setShowAll(all)}
              className={`min-h-9 rounded-full px-4 text-sm font-semibold ${
                showAll === all ? 'bg-brand text-white' : 'border border-line bg-surface text-ink'
              }`}
            >
              {all ? t('team.all', { count: rows.length }) : t('team.upcoming', { days: WINDOW_DAYS })}
            </button>
          ))}
        </div>

        {shown.length === 0 ? (
          <p className="rounded-[var(--radius-card)] bg-surface p-4 text-sm text-muted shadow-card">
            {t('team.noneSoon', { days: WINDOW_DAYS })}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-[var(--radius-card)] bg-surface shadow-card">
            {shown.map((r) => (
              <li key={r.id}>
                <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selected.has(r.id)}
                    onChange={() => toggle(r.id)}
                    className="size-5 accent-[var(--color-brand)]"
                  />
                  <Avatar name={r.name} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.name}</span>
                    <span className="block text-xs text-muted">
                      {r.department} · 🎂 {formatShortDate(r.next, i18n.language)} ·{' '}
                      {r.daysLeft === 0 ? t('team.today') : t('team.daysLeft', { count: r.daysLeft })}
                    </span>
                  </span>
                  {r.status && (
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                        r.status === 'gifted' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'
                      }`}
                    >
                      {t(`team.status.${r.status}`)}
                    </span>
                  )}
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">{t('team.how')}</p>
      </div>

      <div className="sticky bottom-0 border-t border-line bg-surface/95 p-4 backdrop-blur">
        <button
          type="button"
          disabled={!chosen.length}
          onClick={plan}
          className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50 disabled:shadow-none"
        >
          {chosen.length ? t('team.plan', { count: chosen.length }) : t('team.pickSomeone')}
        </button>
      </div>
    </Shell>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('team.title')} />
      {children}
    </>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-lg font-bold tabular-nums">{value}</span>
      <span className="text-xs text-muted">{label}</span>
    </div>
  )
}
