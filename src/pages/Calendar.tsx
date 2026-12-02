import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AddOccasionSheet } from '../components/sheets/AddOccasionSheet'
import { ErrorState, SkeletonList } from '../components/shell/States'
import { api } from '../lib/api'
import { addDays, dateInMonth, daysBetween, monthGrid, parseDate } from '../lib/dates'
import { lowerFirst } from '../lib/format'
import { holidays } from '../lib/holidays'
import { occasionIcon, useMe, useOccasions, useRecipients } from '../lib/queries'
import { askLink, planGiftLink } from '../lib/links'
import { useDaysLeftLabel } from '../lib/useDaysLeftLabel'
import type { OccasionType } from '../shared/contracts'

interface Item {
  key: string
  date: string
  type: OccasionType
  title: string
  personName?: string
  holiday: boolean
  link: string
}

// Calendar tab (DESIGN.md §4.7): month grid with a dot per occasion, the month's list below with days left and
// [Plan gift], and "+ Add occasion". Personal occasions and shared gifting days (8/3, 20/10, 20/11, Tết…) together.
// "Today" is the user's shifted date (time machine), not the device clock.
export default function CalendarPage() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const recipients = useRecipients()
  const occasions = useOccasions()
  const daysLeft = useDaysLeftLabel()
  const [chosenOffset, setOffset] = useState<number | null>(null) // months from today's month; null = automatic
  const [selected, setSelected] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const removeOccasion = useMutation({
    mutationFn: (id: string) => api('DELETE /occasions/:id', { params: { id } }),
    onSuccess: () => {
      setConfirmDeleteId(null)
      void queryClient.invalidateQueries({ queryKey: ['occasions'] })
      void queryClient.invalidateQueries({ queryKey: ['recipients'] })
      void queryClient.invalidateQueries({ queryKey: ['insights'] })
    },
  })

  if (me.isPending || occasions.isPending) return <SkeletonList rows={4} />
  if (me.isError || occasions.isError)
    return <ErrorState onRetry={() => void Promise.all([me.refetch(), occasions.refetch()])} />

  const today = me.data.today
  const base = parseDate(today)
  // Late in a month with nothing left in it (29/11: only the past 20/11), open on next month, where the user's
  // occasions are, instead of an empty-looking page (usability test 29/11)
  const anyLeftThisMonth = [...occasions.data, ...holidays].some((o) => {
    const d = dateInMonth(o.date, o.recurring, base.getFullYear(), base.getMonth())
    return !!d && d >= today
  })
  const offset = chosenOffset ?? (anyLeftThisMonth ? 0 : 1)
  const view = new Date(base.getFullYear(), base.getMonth() + offset, 1)
  const year = view.getFullYear()
  const month = view.getMonth()

  const items: Item[] = []
  for (const o of occasions.data) {
    const date = dateInMonth(o.date, o.recurring, year, month)
    if (!date) continue
    const person = recipients.data?.find((r) => r.id === o.recipientId)
    items.push({
      key: o.id,
      date,
      type: o.type,
      title: o.title,
      personName: person?.name,
      holiday: false,
      link: person
        ? planGiftLink(person, o, t('people.planMessageOccasion', { occasion: lowerFirst(o.title) }))
        : askLink(t('calendar.holidayPrompt', { title: lowerFirst(o.title) })),
    })
  }
  for (const h of holidays) {
    const date = dateInMonth(h.date, h.recurring, year, month)
    if (!date) continue
    const title = t(`holidays.${h.titleKey}`)
    items.push({
      key: h.id,
      date,
      type: h.type,
      title,
      holiday: true,
      link: askLink(t('calendar.holidayPrompt', { title })),
    })
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || Number(a.holiday) - Number(b.holiday))

  const byDate = new Map<string, Item[]>()
  for (const it of items) byDate.set(it.date, [...(byDate.get(it.date) ?? []), it])
  const shown = selected ? (byDate.get(selected) ?? []) : items
  const monthLabel = view.toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'vi-VN', {
    month: 'long',
    year: 'numeric',
  })
  const weekdays = t('calendar.weekdays').split(',')

  function go(delta: number) {
    setOffset(offset + delta)
    setSelected(null)
  }

  return (
    <div className="flex flex-col gap-4 p-4 pb-20">
      <section className="rounded-[var(--radius-card)] bg-surface p-3 shadow-card">
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label={t('calendar.prev')}
            className="grid size-10 place-items-center rounded-full text-xl hover:bg-canvas"
          >
            ‹
          </button>
          <div className="flex items-center gap-2">
            <h1 className="font-semibold first-letter:uppercase">{monthLabel}</h1>
            {offset !== 0 && (
              <button
                type="button"
                onClick={() => go(-offset)}
                className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand"
              >
                {t('people.today')}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => go(1)}
            aria-label={t('calendar.next')}
            className="grid size-10 place-items-center rounded-full text-xl hover:bg-canvas"
          >
            ›
          </button>
        </div>

        <div className="grid grid-cols-7 text-center text-[11px] font-medium text-muted" aria-hidden>
          {weekdays.map((d) => (
            <span key={d} className="py-1">
              {d}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-1" role="grid" aria-label={monthLabel}>
          {monthGrid(year, month).map((d) => {
            const inMonth = parseDate(d).getMonth() === month
            const dayItems = byDate.get(d) ?? []
            const isToday = d === today
            const isSelected = d === selected
            return (
              <button
                key={d}
                type="button"
                role="gridcell"
                disabled={!inMonth}
                aria-selected={isSelected}
                aria-label={`${parseDate(d).getDate()}${dayItems.length ? ` · ${dayItems.map((i) => i.title).join(', ')}` : ''}`}
                onClick={() => setSelected(isSelected ? null : d)}
                className={`relative mx-auto flex size-10 flex-col items-center justify-center rounded-full text-sm disabled:invisible ${
                  isSelected
                    ? 'bg-brand font-semibold text-white'
                    : isToday
                      ? 'font-semibold text-brand ring-2 ring-brand'
                      : d < today
                        ? 'text-muted'
                        : 'hover:bg-canvas'
                }`}
              >
                {parseDate(d).getDate()}
                {dayItems.length > 0 && (
                  <span className="absolute bottom-1 flex gap-0.5">
                    {dayItems.slice(0, 3).map((i) => (
                      <span
                        key={i.key}
                        className={`size-1 rounded-full ${
                          isSelected ? 'bg-white' : i.holiday ? 'bg-warning' : 'bg-brand'
                        }`}
                      />
                    ))}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <p className="mt-2 flex justify-center gap-4 text-[11px] text-muted">
          <span className="flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-brand" /> {t('calendar.legendPersonal')}
          </span>
          <span className="flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-warning" /> {t('calendar.legendHoliday')}
          </span>
        </p>
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-muted uppercase">
            {selected
              ? parseDate(selected).toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'vi-VN', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'numeric',
                })
              : offset === 0
                ? t('calendar.thisMonth', { count: items.length })
                : t('calendar.monthCount', { month: month + 1, count: items.length })}
          </h2>
          {selected && (
            <button type="button" onClick={() => setSelected(null)} className="text-sm font-semibold text-brand">
              {t('calendar.showMonth')}
            </button>
          )}
        </div>
        {shown.length === 0 ? (
          <p className="rounded-[var(--radius-card)] bg-surface px-4 py-6 text-center text-sm text-muted shadow-card">
            {selected ? t('calendar.nothingThatDay') : t('calendar.nothingThisMonth')}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {shown.map((it) => {
              const left = daysBetween(today, it.date)
              return (
                <li
                  key={it.key}
                  className={`flex items-center gap-3 rounded-[var(--radius-card)] bg-surface px-4 py-3 shadow-card ${
                    left < 0 ? 'opacity-60' : ''
                  }`}
                >
                  <span className="flex w-10 shrink-0 flex-col items-center leading-tight">
                    <span className="text-lg font-bold">{parseDate(it.date).getDate()}</span>
                    <span className="text-[10px] text-muted uppercase">
                      {parseDate(it.date).toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'vi-VN', {
                        weekday: 'short',
                      })}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {occasionIcon[it.type]} {it.title}
                    </span>
                    <span className="block text-xs text-muted">
                      {it.holiday ? t('calendar.holiday') : it.personName}
                      {left >= 0 && <span className={left <= 7 ? 'text-brand' : ''}> · {daysLeft(left)}</span>}
                    </span>
                  </span>
                  {!it.holiday && confirmDeleteId === it.key ? (
                    <span className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        disabled={removeOccasion.isPending}
                        onClick={() => removeOccasion.mutate(it.key)}
                        className="tap rounded-full bg-danger px-3 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {t('privacy.delete')}
                      </button>
                      <button
                        type="button"
                        disabled={removeOccasion.isPending}
                        onClick={() => setConfirmDeleteId(null)}
                        className="tap rounded-full border border-line px-2.5 text-xs font-semibold"
                      >
                        {t('settings.cancel')}
                      </button>
                    </span>
                  ) : (
                    <>
                      {left >= 0 && (
                        <Link
                          to={it.link}
                          className="tap shrink-0 rounded-full border border-brand/30 px-3 text-xs font-semibold text-brand"
                        >
                          {it.holiday ? t('calendar.suggest') : t('people.plan')}
                        </Link>
                      )}
                      {!it.holiday && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(it.key)}
                          aria-label={t('calendar.deleteOccasion', { title: it.title })}
                          className="grid size-10 shrink-0 place-items-center rounded-full text-lg leading-none text-muted hover:bg-canvas hover:text-danger"
                        >
                          ×
                        </button>
                      )}
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <button
        type="button"
        onClick={() => setAddOpen(true)}
        className="fixed right-[max(1rem,calc(50%-215px+1rem))] bottom-[calc(var(--spacing-tabbar)+1rem+env(safe-area-inset-bottom))] z-20 flex h-12 items-center gap-1 rounded-full bg-brand px-5 font-semibold text-white shadow-raised"
      >
        + {t('calendar.add')}
      </button>
      <AddOccasionSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        defaultDate={selected && selected >= today ? selected : addDays(today, 7)}
      />
    </div>
  )
}
