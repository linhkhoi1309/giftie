import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { EmptyState, ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { api } from '../lib/api'
import { toIsoDate } from '../lib/dates'
import { formatRelative } from '../lib/format'
import { useMe, useNotifications } from '../lib/queries'
import { useNow } from '../lib/useNow'
import type { Notification } from '../shared/contracts'

const icon: Record<Notification['type'], { emoji: string; tone: string }> = {
  reminder: { emoji: '🎂', tone: 'bg-brand-soft' },
  group: { emoji: '👥', tone: 'bg-[#efeaff]' },
  delivery: { emoji: '🚚', tone: 'bg-success-soft' },
  payment: { emoji: '💳', tone: 'bg-warning-soft' },
  system: { emoji: '🎁', tone: 'bg-canvas' },
}

// Inbox (DESIGN.md §4.10): reminders, group updates and delivery updates, newest first, grouped by day. Tapping an
// item marks it read and opens its link; a reminder opens the Agent with the person and occasion attached.
export default function InboxPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const list = useNotifications()
  const me = useMe()
  const now = useNow()

  // Optimistic: the dot and the bell badge clear immediately
  const markRead = useMutation({
    mutationFn: (ids: string[]) =>
      Promise.all(ids.map((id) => api('POST /notifications/:id/read', { params: { id } }))),
    onMutate: (ids) =>
      queryClient.setQueryData<Notification[]>(['notifications'], (old) =>
        old?.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)),
      ),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  })

  const unreadIds = list.data?.filter((n) => !n.read).map((n) => n.id) ?? []

  function open(n: Notification) {
    if (!n.read) markRead.mutate([n.id])
    navigate(n.link)
  }

  const header = (
    <PageHeader
      title={t('shell.inbox')}
      action={
        unreadIds.length > 0 && (
          <button
            type="button"
            onClick={() => markRead.mutate(unreadIds)}
            className="mr-1 h-9 shrink-0 rounded-full px-3 text-sm font-semibold text-brand hover:bg-brand-soft"
          >
            ✓ {t('inbox.markAllRead')}
          </button>
        )
      }
    />
  )

  if (list.isPending)
    return (
      <>
        {header}
        <SkeletonList rows={4} />
      </>
    )
  if (list.isError)
    return (
      <>
        {header}
        <ErrorState onRetry={() => void list.refetch()} />
      </>
    )
  if (!list.data.length)
    return (
      <>
        {header}
        <EmptyState
          icon="🔔"
          title={t('inbox.empty')}
          action={<p className="text-sm text-muted">{t('inbox.emptyBody')}</p>}
        />
      </>
    )

  // Group by the user's (shifted) day
  const today = me.data?.today ?? toIsoDate(new Date(now))
  const yesterday = toIsoDate(new Date(new Date(`${today}T12:00:00`).getTime() - 86_400_000))
  const groups: { label: string; items: Notification[] }[] = []
  // Notifications carry real instants; the time machine shifts "today", so shift them the same way (a reminder fired
  // by a jump landed under "Earlier" in the usability test)
  const shift = (me.data?.timeOffsetDays ?? 0) * 86_400_000
  for (const n of list.data) {
    const day = toIsoDate(new Date(new Date(n.createdAt).getTime() + shift))
    const label = day === today ? t('inbox.today') : day === yesterday ? t('inbox.yesterday') : t('inbox.earlier')
    const g = groups.find((x) => x.label === label)
    if (g) g.items.push(n)
    else groups.push({ label, items: [n] })
  }

  return (
    <>
      {header}
      <div className="flex flex-col gap-5 p-4">
        {groups.map((g) => (
          <section key={g.label} className="flex flex-col gap-2">
            <h2 className="px-1 text-sm font-semibold text-muted uppercase">{g.label}</h2>
            <ul className="flex flex-col gap-2">
              {g.items.map((n) => (
                <li key={n.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => open(n)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && open(n)}
                    className={`flex cursor-pointer gap-3 rounded-[var(--radius-card)] px-4 py-3 shadow-card ${
                      n.read ? 'bg-surface' : 'bg-surface ring-1 ring-brand/25'
                    }`}
                  >
                    <span
                      className={`grid size-10 shrink-0 place-items-center rounded-full text-lg ${icon[n.type].tone}`}
                      aria-hidden
                    >
                      {icon[n.type].emoji}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-start justify-between gap-2">
                        <span className={`text-sm ${n.read ? 'font-medium' : 'font-semibold'}`}>{n.title}</span>
                        <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted">
                          {formatRelative(n.createdAt, i18n.language, now)}
                          {!n.read && <span className="size-2 rounded-full bg-brand" aria-label={t('inbox.unread')} />}
                        </span>
                      </span>
                      <span className="line-clamp-2 text-sm text-muted">{n.body}</span>
                      {n.type === 'reminder' && (
                        <span className="mt-1.5 self-start rounded-full bg-brand px-3 py-1.5 text-xs font-semibold text-white">
                          🎁 {t('inbox.planGift')}
                        </span>
                      )}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  )
}
