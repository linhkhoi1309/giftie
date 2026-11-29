import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { AddPersonSheet } from '../components/sheets/AddPersonSheet'
import { Avatar, EmptyState, ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { formatShortDate } from '../lib/dates'
import { occasionIcon, upcoming, useMe, useOccasions, useRecipients } from '../lib/queries'
import { useDaysLeftLabel } from '../lib/useDaysLeftLabel'

// People list (DESIGN.md §4.7): avatar, name, relationship, next occasion; soonest first.
export default function PeoplePage() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const recipients = useRecipients()
  const occasions = useOccasions()
  const daysLeft = useDaysLeftLabel()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const addButton = (
    <button
      type="button"
      onClick={() => setAdding(true)}
      className="mr-2 h-9 shrink-0 rounded-full bg-brand px-4 text-sm font-semibold text-white"
    >
      + {t('people.addButton')}
    </button>
  )

  const loading = me.isPending || recipients.isPending || occasions.isPending
  const failed = me.isError || recipients.isError || occasions.isError
  const retry = () => void Promise.all([me.refetch(), recipients.refetch(), occasions.refetch()])

  const rows =
    me.data && recipients.data && occasions.data
      ? recipients.data
          .map((r) => ({
            r,
            next: upcoming(
              occasions.data.filter((o) => o.recipientId === r.id),
              me.data.today,
            )[0],
          }))
          .sort((a, b) => (a.next?.daysLeft ?? 9999) - (b.next?.daysLeft ?? 9999))
      : []

  return (
    <>
      <PageHeader title={t('people.title')} action={addButton} />
      <AddPersonSheet open={adding} onClose={() => setAdding(false)} onSaved={(r) => navigate(`/people/${r.id}`)} />
      {loading ? (
        <SkeletonList />
      ) : failed ? (
        <ErrorState onRetry={retry} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="👥"
          title={t('people.empty')}
          action={
            <button type="button" onClick={() => setAdding(true)} className="rounded-full bg-brand px-5 py-2.5 font-semibold text-white">
              + {t('people.addButton')}
            </button>
          }
        />
      ) : (
        <ul className="flex flex-col gap-2 p-4">
          {rows.map(({ r, next }) => (
            <li key={r.id}>
              <Link
                to={`/people/${r.id}`}
                className="flex items-center gap-3 rounded-[var(--radius-card)] bg-surface p-3 shadow-card active:bg-brand-soft"
              >
                <Avatar name={r.name} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{r.name}</p>
                  <p className="truncate text-sm text-muted">
                    {t(`people.rel.${r.relationship}`, { defaultValue: r.relationship })}
                  </p>
                </div>
                {next && (
                  <div className="shrink-0 text-right">
                    <p className="text-sm">
                      {occasionIcon[next.type]} {formatShortDate(next.nextDate, i18n.language)}
                    </p>
                    <p className={`text-xs font-medium ${next.daysLeft <= 7 ? 'text-brand' : 'text-muted'}`}>
                      {daysLeft(next.daysLeft)}
                    </p>
                  </div>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
