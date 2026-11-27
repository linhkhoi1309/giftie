import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { MemoryItem } from '../components/people/MemoryItem'
import { Avatar, ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { useRecipients } from '../lib/queries'
import { useForgetMemory } from '../lib/useForgetMemory'

// Privacy screen (DESIGN.md §4.11, P2): everything Giftie remembers about your people, where each fact came from,
// and delete, one by one or all the agent learned on its own. Personal data handling per Decree 13/2023.
export default function PrivacyPage() {
  const { t } = useTranslation()
  const recipients = useRecipients()
  const forget = useForgetMemory()
  const [confirmAll, setConfirmAll] = useState(false)
  const [filter, setFilter] = useState<'all' | 'agent'>('all')

  const header = <PageHeader title={t('privacy.title')} />
  if (recipients.isPending)
    return (
      <>
        {header}
        <SkeletonList rows={4} />
      </>
    )
  if (recipients.isError)
    return (
      <>
        {header}
        <ErrorState onRetry={() => void recipients.refetch()} />
      </>
    )

  const all = recipients.data.flatMap((r) => r.memories.map((m) => ({ r, m })))
  const learned = all.filter(({ m }) => m.source === 'agent')
  const shown = recipients.data
    .map((r) => ({ r, memories: r.memories.filter((m) => filter === 'all' || m.source === 'agent') }))
    .filter((x) => x.memories.length > 0)

  async function forgetAllLearned() {
    for (const { r, m } of learned) await forget.mutateAsync({ recipientId: r.id, memoryId: m.id })
    setConfirmAll(false)
  }

  return (
    <>
      {header}
      <div className="flex flex-col gap-5 p-4">
        <section className="flex flex-col gap-2 rounded-[var(--radius-card)] bg-brand-soft p-4 text-sm">
          <p className="font-semibold">🔒 {t('privacy.introTitle')}</p>
          <p>{t('privacy.intro')}</p>
          <p className="text-xs text-muted">
            {t('privacy.counts', { total: all.length, learned: learned.length, people: recipients.data.length })}
          </p>
        </section>

        <div className="flex gap-1 rounded-full bg-surface p-1 shadow-card" role="tablist">
          {(['all', 'agent'] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={`min-h-9 flex-1 rounded-full text-sm font-semibold ${filter === f ? 'bg-brand text-white' : 'text-muted'}`}
            >
              {t(`privacy.filter.${f}`)}
            </button>
          ))}
        </div>

        {shown.length === 0 ? (
          <p className="rounded-[var(--radius-card)] bg-surface px-4 py-6 text-center text-sm text-muted shadow-card">
            {t('privacy.empty')}
          </p>
        ) : (
          shown.map(({ r, memories }) => (
            <section key={r.id} className="flex flex-col gap-2">
              <Link to={`/people/${r.id}`} className="flex items-center gap-2 px-1">
                <Avatar name={r.name} size={28} />
                <span className="text-sm font-semibold">{r.name}</span>
                <span className="text-xs text-muted">· {memories.length}</span>
              </Link>
              <ul className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
                {memories.map((m) => (
                  <MemoryItem key={m.id} memory={m} recipientId={r.id} />
                ))}
              </ul>
            </section>
          ))
        )}

        {learned.length > 0 &&
          (confirmAll ? (
            <div className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-danger/30 bg-danger-soft p-4">
              <p className="text-sm font-medium text-danger">{t('privacy.confirmAll', { count: learned.length })}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void forgetAllLearned()}
                  disabled={forget.isPending}
                  className="min-h-10 flex-1 rounded-full bg-danger text-sm font-semibold text-white disabled:opacity-50"
                >
                  {forget.isPending ? t('privacy.deleting') : t('privacy.delete')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAll(false)}
                  className="min-h-10 rounded-full border border-line bg-surface px-4 text-sm font-semibold"
                >
                  {t('settings.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmAll(true)}
              className="self-center text-sm font-semibold text-danger"
            >
              {t('privacy.forgetLearned')}
            </button>
          ))}
      </div>
    </>
  )
}
