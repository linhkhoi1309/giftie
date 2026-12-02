import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { OrderStatusChip } from '../components/orders/OrderStatusChip'
import { SparklesIcon } from '../components/shell/icons'
import { features } from '../features'
import { formatVnd, formatVndShort, lowerFirst } from '../lib/format'
import { orderTitle } from '../lib/orders'
import { upcomingHolidays } from '../lib/holidays'
import { occasionIcon, upcoming, useBudgetInsight, useEmployees, useMe, useOccasions, useOrders, useRecipients } from '../lib/queries'
import { askLink, planGiftLink } from '../lib/links'
import { useDaysLeftLabel } from '../lib/useDaysLeftLabel'

const UPCOMING_DAYS = 60

interface Card {
  key: string
  icon: string
  title: string
  sub?: string
  daysLeft: number
  link: string
}

// Home (DESIGN.md §4.2): greeting + Ask, the next occasions (yours and shared gifting days), this month's gifting
// budget (P1), quick actions and recent orders. Everything uses the user's shifted `today` (time machine).
export default function Home() {
  const { t } = useTranslation()
  const me = useMe()
  return (
    <div className="flex flex-col gap-5 p-4">
      {me.isPending ? (
        <div className="h-8 w-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />
      ) : (
        <h1 className="text-2xl font-bold">{t('home.greeting', { name: me.data?.name ?? t('home.you') })}</h1>
      )}
      <Link
        to="/agent"
        className="flex items-center gap-3 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3.5 text-muted shadow-card"
      >
        <SparklesIcon size={20} className="text-brand" />
        {t('home.ask')}
      </Link>
      <Upcoming />
      {features.budgetInsight && <BudgetWidget />}
      <QuickActions />
      <Recent />
    </div>
  )
}

function SectionTitle({ children, to }: { children: string; to?: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center justify-between px-1">
      <h2 className="text-sm font-semibold text-muted uppercase">{children}</h2>
      {to && (
        <Link to={to} className="tap text-sm font-semibold text-brand">
          {t('home.seeAll')}
        </Link>
      )}
    </div>
  )
}

function Upcoming() {
  const { t } = useTranslation()
  const me = useMe()
  const occasions = useOccasions()
  const recipients = useRecipients()
  const daysLeft = useDaysLeftLabel()

  if (!me.data || !occasions.data)
    return (
      <section className="flex flex-col gap-2">
        <SectionTitle>{t('home.upcoming')}</SectionTitle>
        <div className="h-[132px] animate-pulse rounded-[var(--radius-card)] bg-surface" aria-busy="true" />
      </section>
    )

  const today = me.data.today
  const cards: Card[] = [
    ...upcoming(occasions.data, today)
      .filter((o) => o.daysLeft <= UPCOMING_DAYS)
      .map((o) => {
        const person = recipients.data?.find((r) => r.id === o.recipientId)
        return {
          key: o.id,
          icon: occasionIcon[o.type],
          title: person?.name ?? o.title,
          sub: person ? o.title : undefined,
          daysLeft: o.daysLeft,
          link: person
            ? planGiftLink(person, o, t('people.planMessageOccasion', { occasion: lowerFirst(o.title) }))
            : askLink(t('calendar.holidayPrompt', { title: lowerFirst(o.title) })),
        }
      }),
    ...upcomingHolidays(today, UPCOMING_DAYS).map((h) => {
      const title = t(`holidays.${h.titleKey}`)
      return {
        key: h.id,
        icon: occasionIcon[h.type],
        title,
        sub: t('calendar.holiday'),
        daysLeft: h.daysLeft,
        link: askLink(t('calendar.holidayPrompt', { title })),
      }
    }),
  ].sort((a, b) => a.daysLeft - b.daysLeft)

  return (
    <section className="flex flex-col gap-2">
      <SectionTitle to="/calendar">{t('home.upcoming')}</SectionTitle>
      {cards.length === 0 ? (
        <p className="rounded-[var(--radius-card)] bg-surface px-4 py-5 text-center text-sm text-muted shadow-card">
          {t('home.noUpcoming')}
        </p>
      ) : (
        <ul className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {cards.slice(0, 8).map((c) => (
            <li
              key={c.key}
              className="flex w-36 shrink-0 snap-start flex-col gap-1 rounded-[var(--radius-card)] bg-surface p-3 shadow-card"
            >
              <span className="text-2xl" aria-hidden>
                {c.icon}
              </span>
              <span className="truncate font-semibold">{c.title}</span>
              <span className="truncate text-xs text-muted">{c.sub ?? ' '}</span>
              <span className={`text-xs font-medium ${c.daysLeft <= 7 ? 'text-brand' : 'text-muted'}`}>
                {daysLeft(c.daysLeft)}
              </span>
              <Link
                to={c.link}
                className="tap mt-1 justify-center rounded-full bg-brand-soft text-center text-xs font-semibold text-brand"
              >
                {t('people.plan')}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function BudgetWidget() {
  const { t } = useTranslation()
  const insight = useBudgetInsight()
  if (insight.isPending)
    return <div className="h-32 animate-pulse rounded-[var(--radius-card)] bg-surface" aria-busy="true" />
  if (insight.isError) return null // optional widget: fail quietly

  const b = insight.data
  const total = b.spent + b.projected
  const scale = Math.max(b.budget, total) || 1
  const over = total - b.budget
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle>{t('home.budgetTitle')}</SectionTitle>
      <div className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
        <div className="flex h-2.5 overflow-hidden rounded-full bg-canvas" aria-hidden>
          <div className="h-full bg-brand" style={{ width: `${(b.spent / scale) * 100}%` }} />
          <div
            className={`h-full ${over > 0 ? 'bg-danger/70' : 'bg-brand/35'}`}
            style={{ width: `${(b.projected / scale) * 100}%` }}
          />
        </div>
        <p className="flex justify-between gap-2 text-sm">
          <span>
            <span className="font-semibold tabular-nums">{formatVndShort(total)}</span>
            <span className="text-muted"> / {formatVndShort(b.budget)}</span>
          </span>
          <span className="text-xs text-muted">
            {t('home.budgetSplit', { spent: formatVndShort(b.spent), projected: formatVndShort(b.projected) })}
          </span>
        </p>
        <p className="text-sm">
          {t('home.budgetOccasions', { count: b.occasions.length })}
          {b.heaviest && (
            <span className="text-muted">
              {' · '}
              {t('home.budgetHeaviest', { title: b.heaviest.title, amount: formatVndShort(b.heaviest.estimate) })}
            </span>
          )}
        </p>
        {over > 0 ? (
          <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            ⚠ {t('home.budgetOver', { amount: formatVnd(over) })}
          </p>
        ) : (
          <p className="rounded-lg bg-success-soft px-3 py-2 text-sm font-medium text-success">
            ✓ {t('home.budgetOk', { amount: formatVnd(-over) })}
          </p>
        )}
        <Link
          to={askLink(t('home.budgetPrompt'))}
          className="tap self-start text-sm font-semibold text-brand"
        >
          {t('home.budgetPlan')} ›
        </Link>
      </div>
    </section>
  )
}

function QuickActions() {
  const { t } = useTranslation()
  // Company accounts (Lan) get the B2B dashboard here too: in Settings alone judges didn't find it (usability test)
  const employees = useEmployees(features.teamDashboard)
  const actions = [
    { to: '/agent', icon: '🎁', label: t('home.actionPlan') },
    // Browse partner shops and buy without the assistant
    { to: '/shop', icon: '🛍️', label: t('home.actionShop') },
    ...(features.groupGifting
      ? [{ to: askLink(t('groups.newPrompt')), icon: '👥', label: t('home.actionGroup') }]
      : []),
    { to: '/people', icon: '💞', label: t('people.title') },
    ...(employees.data?.length ? [{ to: '/team', icon: '🏢', label: t('home.actionTeam') }] : []),
  ]
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle>{t('home.quickActions')}</SectionTitle>
      <div className={`grid gap-2 ${actions.length > 4 ? 'grid-cols-5' : actions.length > 3 ? 'grid-cols-4' : 'grid-cols-3'}`}>
        {actions.map((a) => (
          <Link
            key={a.label}
            to={a.to}
            className="flex flex-col items-center gap-1.5 rounded-[var(--radius-card)] bg-surface px-2 py-3 text-center text-xs font-medium shadow-card"
          >
            <span className="text-2xl" aria-hidden>
              {a.icon}
            </span>
            {a.label}
          </Link>
        ))}
      </div>
    </section>
  )
}

function Recent() {
  const { t } = useTranslation()
  const orders = useOrders()
  const recipients = useRecipients()
  if (!orders.data?.length) return null
  const latest = [...orders.data].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3)
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle to="/wallet">{t('home.recent')}</SectionTitle>
      <ul className="flex flex-col divide-y divide-line rounded-[var(--radius-card)] bg-surface px-4 shadow-card">
        {latest.map((o) => {
          const who = recipients.data?.find((r) => r.id === o.recipientId)?.name
          return (
            <li key={o.id}>
              <Link to={`/orders/${o.id}`} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span className="min-w-0 truncate">
                  {orderTitle(o, t)}
                  {who && <span className="text-muted"> → {who}</span>}
                </span>
                <OrderStatusChip status={o.status} />
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
