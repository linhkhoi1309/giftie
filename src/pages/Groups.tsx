import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { FundProgress } from '../components/groups/FundProgress'
import { FundStatusChip } from '../components/groups/FundStatusChip'
import { EmptyState, ErrorState, SkeletonList } from '../components/shell/States'
import { formatRelative } from '../lib/format'
import { useFunds } from '../lib/queries'
import { askLink } from '../lib/links'
import { useNow } from '../lib/useNow'
import type { FundStatus, GroupFund } from '../shared/contracts'

const ACTIVE: FundStatus[] = ['collecting', 'reached', 'extended', 'deadline_missed']

// Groups tab (DESIGN.md §4.8): active funds with progress, then completed ones, and "+ New group gift" (agent).
export default function GroupsPage() {
  const { t } = useTranslation()
  const funds = useFunds()

  const newGift = (
    <Link
      to={askLink(t('groups.newPrompt'))}
      className="rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white shadow-raised"
    >
      + {t('groups.new')}
    </Link>
  )

  if (funds.isPending) return <SkeletonList rows={3} />
  if (funds.isError) return <ErrorState onRetry={() => void funds.refetch()} />
  if (!funds.data.length) return <EmptyState icon="👥" title={t('groups.empty')} action={newGift} />

  const active = funds.data.filter((f) => ACTIVE.includes(f.status))
  const done = funds.data.filter((f) => !ACTIVE.includes(f.status))

  return (
    <div className="flex flex-col gap-5 p-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold">{t('groups.title')}</h1>
        {newGift}
      </div>
      {active.length > 0 && <FundList title={t('groups.active')} funds={active} />}
      {done.length > 0 && <FundList title={t('groups.completed')} funds={done} />}
    </div>
  )
}

function FundList({ title, funds }: { title: string; funds: GroupFund[] }) {
  const { t, i18n } = useTranslation()
  const now = useNow()
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-sm font-semibold text-muted uppercase">{title}</h2>
      <ul className="flex flex-col gap-2">
        {funds.map((f) => {
          const overdue = f.status === 'collecting' && Date.parse(f.deadline) < now
          return (
            <li key={f.id}>
              <Link
                to={`/groups/${f.id}`}
                className="flex flex-col gap-2.5 rounded-[var(--radius-card)] bg-surface p-4 shadow-card"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="font-semibold">{f.title}</span>
                  <FundStatusChip status={f.status} overdue={overdue} />
                </span>
                <FundProgress collected={f.collected} target={f.targetAmount} />
                <span className="text-xs text-muted">
                  {!f.approvalAt
                    ? `🔐 ${t('groups.needsApproval')}`
                    : ACTIVE.includes(f.status)
                      ? t('groups.deadline', { when: formatRelative(f.deadline, i18n.language) })
                      : f.giftPlan.summary}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
