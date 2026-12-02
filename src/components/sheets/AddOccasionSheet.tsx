import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import { occasionIcon, useRecipients } from '../../lib/queries'
import type { OccasionType } from '../../shared/contracts'
import { Sheet } from './Sheet'

const TYPES: OccasionType[] = [
  'birthday',
  'anniversary',
  'wedding',
  'women_day',
  'teacher_day',
  'tet',
  'farewell',
  'thank_you',
  'other',
]
const YEARLY: OccasionType[] = ['birthday', 'anniversary', 'women_day', 'teacher_day', 'tet']
const REMIND = [1, 3, 7, 14]

// "+ Add occasion" from the Calendar (DESIGN.md §4.7): who, what, when, yearly or not, and when to remind.
export function AddOccasionSheet(props: { open: boolean; onClose: () => void; defaultDate: string }) {
  return props.open ? <AddOccasion {...props} /> : null
}

function AddOccasion({ onClose, defaultDate }: { open: boolean; onClose: () => void; defaultDate: string }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const recipients = useRecipients()
  const [recipientId, setRecipientId] = useState('')
  const [type, setType] = useState<OccasionType>('birthday')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(defaultDate)
  const [recurring, setRecurring] = useState(true)
  const [remind, setRemind] = useState(7)

  const person = recipients.data?.find((r) => r.id === recipientId)
  // Suggested title only when a person is picked ("Sinh nhật Mẹ"); without a person the user must enter a name
  const suggested = person ? `${t(`occasionType.${type}`)} ${person.name}` : ''
  const finalTitle = title.trim() || suggested

  const save = useMutation({
    mutationFn: () =>
      api('POST /occasions', {
        body: {
          recipientId: recipientId || undefined,
          type,
          title: finalTitle,
          date,
          recurring,
          reminderDaysBefore: remind,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['occasions'] })
      void queryClient.invalidateQueries({ queryKey: ['insights'] })
      if (recipientId) void queryClient.invalidateQueries({ queryKey: ['recipients', recipientId] })
      onClose()
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (date && finalTitle && !save.isPending) save.mutate()
  }

  const field = 'h-11 rounded-xl border border-line bg-surface px-3 text-base font-normal'

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('calendar.addTitle')}
      footer={
        <>
          {save.isError && (
            <p role="alert" className="mb-2 text-center text-sm text-danger">
              {t('calendar.saveError')}
            </p>
          )}
          <button
            type="submit"
            form="add-occasion"
            disabled={!date || !finalTitle || save.isPending}
            className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50"
          >
            {save.isPending ? t('studio.saving') : t('calendar.save')}
          </button>
        </>
      }
    >
      <form id="add-occasion" onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('calendar.person')}
          <select value={recipientId} onChange={(e) => setRecipientId(e.target.value)} className={field}>
            <option value="">{t('calendar.noPerson')}</option>
            {recipients.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-col gap-2 text-sm font-medium">
          {t('calendar.type')}
          <div className="flex flex-wrap gap-2">
            {TYPES.map((x) => (
              <button
                key={x}
                type="button"
                aria-pressed={type === x}
                onClick={() => {
                  setType(x)
                  setRecurring(YEARLY.includes(x))
                }}
                className={`min-h-9 rounded-full border px-3 text-sm ${
                  type === x ? 'border-brand bg-brand text-white' : 'border-line'
                }`}
              >
                {occasionIcon[x]} {t(`occasionType.${x}`)}
              </button>
            ))}
          </div>
        </div>

        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('calendar.name')}
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={suggested || t('calendar.namePlaceholder')}
            maxLength={80}
            required={!person}
            className={field}
          />
          {!person && !title.trim() && <span className="text-xs font-normal text-muted">{t('calendar.needWhoOrName')}</span>}
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('calendar.date')}
          <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={field} />
        </label>

        <label className="flex items-center justify-between gap-3 text-sm font-medium">
          {t('calendar.yearly')}
          <input
            type="checkbox"
            checked={recurring}
            onChange={(e) => setRecurring(e.target.checked)}
            className="size-5 accent-brand"
          />
        </label>

        <div className="flex flex-col gap-2 text-sm font-medium">
          {t('calendar.remind')}
          <div className="flex gap-2">
            {REMIND.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={remind === d}
                onClick={() => setRemind(d)}
                className={`min-h-9 flex-1 rounded-full border text-sm ${
                  remind === d ? 'border-brand bg-brand text-white' : 'border-line'
                }`}
              >
                {t('calendar.daysBefore', { count: d })}
              </button>
            ))}
          </div>
        </div>
      </form>
    </Sheet>
  )
}
