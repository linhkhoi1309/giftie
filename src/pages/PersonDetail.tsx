import { useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { MemoryItem } from '../components/people/MemoryItem'
import { AddPersonSheet } from '../components/sheets/AddPersonSheet'
import { Sheet } from '../components/sheets/Sheet'
import { Avatar, ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { ApiFailure, api } from '../lib/api'
import { formatShortDate, parseDate } from '../lib/dates'
import { formatVnd, lowerFirst } from '../lib/format'
import { orderTitle } from '../lib/orders'
import { planGiftLink } from '../lib/links'
import { occasionIcon, upcoming, useMe, useRecipient } from '../lib/queries'
import { isValidEmail } from '../lib/text'
import { useDaysLeftLabel } from '../lib/useDaysLeftLabel'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-sm font-semibold text-muted uppercase">{title}</h2>
      <div className="rounded-[var(--radius-card)] bg-surface p-4 shadow-card">{children}</div>
    </section>
  )
}

// Person detail (DESIGN.md §4.7): profile, what Giftie remembers, occasions, gift history, Plan gift; "Sửa" edits
// everything in the add form, and "Xoá" removes the person with their occasions (past orders stay).
export default function PersonDetailPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const me = useMe()
  const person = useRecipient(id)
  const daysLeft = useDaysLeftLabel()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmOccasionId, setConfirmOccasionId] = useState<string | null>(null)
  const removeOccasion = useMutation({
    mutationFn: (occasionId: string) => api('DELETE /occasions/:id', { params: { id: occasionId } }),
    onSuccess: () => {
      setConfirmOccasionId(null)
      void queryClient.invalidateQueries({ queryKey: ['recipients', id] })
      void queryClient.invalidateQueries({ queryKey: ['recipients'] })
      void queryClient.invalidateQueries({ queryKey: ['occasions'] })
      void queryClient.invalidateQueries({ queryKey: ['insights'] })
    },
  })
  const remove = useMutation({
    mutationFn: () => api('DELETE /recipients/:id', { params: { id } }),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ['recipients', id] })
      void queryClient.invalidateQueries({ queryKey: ['recipients'] })
      void queryClient.invalidateQueries({ queryKey: ['occasions'] })
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      navigate('/people', { replace: true })
    },
  })
  const removeError =
    remove.error instanceof ApiFailure && remove.error.body.error === 'person_busy'
      ? t('people.deleteBusy')
      : remove.error
        ? t('people.deleteError')
        : null

  if (person.isPending || me.isPending)
    return (
      <>
        <PageHeader title="" />
        <SkeletonList rows={3} />
      </>
    )
  if (person.isError || me.isError) {
    const notFound = person.error instanceof ApiFailure && person.error.status === 404
    return (
      <>
        <PageHeader title={t('people.title')} />
        {notFound ? (
          <p className="p-8 text-center text-muted">{t('people.notFound')}</p>
        ) : (
          <ErrorState onRetry={() => void Promise.all([person.refetch(), me.refetch()])} />
        )}
      </>
    )
  }

  const r = person.data
  const occasions = upcoming(r.occasions, me.data.today)
  const next = occasions[0]
  const relationship = t(`people.rel.${r.relationship}`, { defaultValue: r.relationship })
  const planMessage = next
    ? t('people.planMessageOccasion', { occasion: lowerFirst(next.title) })
    : t('people.planMessage', { name: r.name })

  return (
    <>
      <PageHeader
        title={r.name}
        action={
          <button type="button" onClick={() => setEditing(true)} className="px-3 text-sm font-semibold text-brand">
            {t('people.edit')}
          </button>
        }
      />
      <div className="flex flex-col gap-5 p-4">
        <div className="flex flex-col items-center gap-2 pt-2 text-center">
          <Avatar name={r.name} size={72} />
          <div>
            <h1 className="text-xl font-bold">{r.name}</h1>
            <p className="text-sm text-muted">
              {relationship} · {t('people.callThem', { term: r.kinshipTerm })}
            </p>
          </div>
          {next && (
            <p className="rounded-full bg-brand-soft px-3 py-1 text-sm font-medium text-brand">
              {occasionIcon[next.type]} {next.title} · {daysLeft(next.daysLeft)}
            </p>
          )}
          <Link
            to={planGiftLink(r, next, planMessage)}
            className="mt-1 flex h-12 w-full items-center justify-center rounded-full bg-brand font-semibold text-white shadow-raised"
          >
            🎁 {t('people.planGift')}
          </Link>
        </div>

        <Section title={t('people.profile')}>
          <dl className="flex flex-col gap-2 text-sm">
            {r.birthday && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted">{t('people.birthday')}</dt>
                <dd>{`${parseDate(r.birthday).getDate()}/${parseDate(r.birthday).getMonth() + 1}`}</dd>
              </div>
            )}
            {r.address && (
              <div className="flex justify-between gap-4">
                <dt className="shrink-0 text-muted">{t('people.address')}</dt>
                <dd className="text-right">{r.address}</dd>
              </div>
            )}
            <EmailRow id={r.id} email={r.email} />
          </dl>
          {r.interests.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {r.interests.map((i) => (
                <span key={i} className="rounded-full bg-canvas px-2.5 py-1 text-xs">
                  {i}
                </span>
              ))}
            </div>
          )}
        </Section>

        <Section title={t('people.memories')}>
          {r.memories.length === 0 ? (
            <p className="text-sm text-muted">{t('people.noMemories')}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {r.memories.map((m) => (
                <MemoryItem key={m.id} memory={m} recipientId={r.id} />
              ))}
            </ul>
          )}
        </Section>

        <Section title={t('people.occasions')}>
          {occasions.length === 0 ? (
            <p className="text-sm text-muted">{t('people.noOccasions')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {occasions.map((o) => (
                <li key={o.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="text-xl" aria-hidden>
                    {occasionIcon[o.type]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{o.title}</p>
                    <p className="text-xs text-muted">
                      {formatShortDate(o.nextDate, i18n.language, true)} · {daysLeft(o.daysLeft)}
                    </p>
                  </div>
                  {confirmOccasionId === o.id ? (
                    <span className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        disabled={removeOccasion.isPending}
                        onClick={() => removeOccasion.mutate(o.id)}
                        className="tap rounded-full bg-danger px-3 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {t('privacy.delete')}
                      </button>
                      <button
                        type="button"
                        disabled={removeOccasion.isPending}
                        onClick={() => setConfirmOccasionId(null)}
                        className="tap rounded-full border border-line px-2.5 text-xs font-semibold"
                      >
                        {t('settings.cancel')}
                      </button>
                    </span>
                  ) : (
                    <>
                      <Link
                        to={planGiftLink(r, o, t('people.planMessageOccasion', { occasion: lowerFirst(o.title) }))}
                        className="tap shrink-0 rounded-full border border-brand/30 px-3 text-xs font-semibold text-brand"
                      >
                        {t('people.plan')}
                      </Link>
                      <button
                        type="button"
                        onClick={() => setConfirmOccasionId(o.id)}
                        aria-label={t('calendar.deleteOccasion', { title: o.title })}
                        className="grid size-10 shrink-0 place-items-center rounded-full text-lg leading-none text-muted hover:bg-canvas hover:text-danger"
                      >
                        ×
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t('people.history')}>
          {r.orders.length === 0 ? (
            <p className="text-sm text-muted">{t('people.noHistory')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {r.orders.map((o) => (
                <li key={o.id} className="py-2.5 text-sm first:pt-0 last:pb-0">
                  <Link to={`/orders/${o.id}`} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{orderTitle(o, t)}</p>
                      <p className="text-xs text-muted">
                        {new Date(o.createdAt).toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'vi-VN')}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tabular-nums">{formatVnd(o.total)}</p>
                      <p className="text-xs text-success">{t(`orders.status.${o.status}`)}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <button
          type="button"
          onClick={() => {
            remove.reset()
            setDeleting(true)
          }}
          className="min-h-11 rounded-full border border-danger/30 text-sm font-semibold text-danger"
        >
          🗑️ {t('people.delete')}
        </button>
      </div>

      <AddPersonSheet open={editing} person={r} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
      <Sheet
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t('people.deleteTitle', { name: r.name })}
        footer={
          <div className="flex flex-col gap-2">
            {removeError && (
              <p role="alert" className="text-center text-sm text-danger">
                {removeError}
              </p>
            )}
            <button
              type="button"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
              className="h-12 rounded-full bg-danger font-semibold text-white disabled:opacity-60"
            >
              {remove.isPending ? t('people.deleting') : t('people.deleteConfirm')}
            </button>
            <button type="button" onClick={() => setDeleting(false)} className="h-11 text-sm font-semibold text-muted">
              {t('settings.cancel')}
            </button>
          </div>
        }
      >
        <p className="text-sm">{t('people.deleteBody', { name: r.name })}</p>
      </Sheet>
    </>
  )
}

// Where the gift email with the card link goes (REFINEMENT.md): shown, added or changed in place
function EmailRow({ id, email }: { id: string; email?: string }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(email ?? '')
  const save = useMutation({
    mutationFn: () => {
      const clean = value.trim().toLowerCase()
      if (clean && !isValidEmail(clean)) throw new ApiFailure(400, { error: 'invalid_email', message: '' })
      return api('PATCH /recipients/:id', { params: { id }, body: { email: clean } })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['recipients'] })
      setEditing(false)
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!save.isPending) save.mutate()
  }

  if (!editing)
    return (
      <div className="flex items-center justify-between gap-4">
        <dt className="shrink-0 text-muted">{t('people.email')}</dt>
        <dd className="flex min-w-0 items-center gap-2">
          {email && <span className="truncate">{email}</span>}
          <button type="button" onClick={() => setEditing(true)} className="shrink-0 font-semibold text-brand">
            {email ? t('people.edit') : `+ ${t('people.addEmail')}`}
          </button>
        </dd>
      </div>
    )
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1">
        <span className="text-muted">{t('people.email')}</span>
        <input
          type="email"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus
          autoCapitalize="none"
          maxLength={120}
          placeholder="ten@gmail.com"
          className="h-10 rounded-xl border border-line bg-surface px-3 text-base"
        />
      </label>
      {save.isError && <p className="text-xs text-danger">{t('people.emailError')}</p>}
      <div className="flex justify-end gap-3">
        <button type="button" onClick={() => setEditing(false)} className="text-muted">
          {t('settings.cancel')}
        </button>
        <button type="submit" disabled={save.isPending} className="font-semibold text-brand disabled:opacity-60">
          {t('people.save')}
        </button>
      </div>
    </form>
  )
}
