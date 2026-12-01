import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import type { Recipient } from '../../shared/contracts'
import { Sheet } from './Sheet'

// Common relationships first, each with how people usually address them (editable): the kinship term is what the
// agent and the card writer use ("Gửi mẹ…", "Chúc em…")
const RELATIONSHIPS: { key: string; kinship: string }[] = [
  { key: 'mother', kinship: 'mẹ' },
  { key: 'father', kinship: 'ba' },
  { key: 'partner', kinship: 'em' },
  { key: 'friend', kinship: 'bạn' },
  { key: 'colleague', kinship: 'bạn' },
  { key: 'boss', kinship: 'sếp' },
  { key: 'teacher', kinship: 'cô' },
  { key: 'other', kinship: '' },
]
const AREAS = ['HCM', 'HN', 'DN'] as const

// "+ Thêm" on People: who they are, how you call them, birthday (adds a yearly reminder), interests, where to deliver
export function AddPersonSheet(props: { open: boolean; onClose: () => void; onSaved: (r: Recipient) => void }) {
  return props.open ? <AddPerson {...props} /> : null
}

function AddPerson({ onClose, onSaved }: { onClose: () => void; onSaved: (r: Recipient) => void }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [relationship, setRelationship] = useState('friend')
  const [kinship, setKinship] = useState('bạn')
  const [birthday, setBirthday] = useState('')
  const [interests, setInterests] = useState('')
  const [area, setArea] = useState<string>('HCM')
  const [address, setAddress] = useState('')
  const [email, setEmail] = useState('')

  const save = useMutation({
    mutationFn: () =>
      api('POST /recipients', {
        body: {
          name: name.trim(),
          relationship,
          kinshipTerm: kinship.trim() || name.trim(),
          birthday: birthday || undefined,
          interests: interests
            .split(/[,;\n]/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 10),
          deliveryArea: area || undefined,
          address: address.trim() || undefined,
          email: email.trim().toLowerCase() || undefined,
        },
      }),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: ['recipients'] })
      void queryClient.invalidateQueries({ queryKey: ['occasions'] })
      onSaved(r)
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (name.trim() && !save.isPending) save.mutate()
  }

  const field = 'h-11 rounded-xl border border-line bg-surface px-3 text-base font-normal'
  const chip = (on: boolean) =>
    `min-h-9 rounded-full border px-3 text-sm ${on ? 'border-brand bg-brand text-white' : 'border-line'}`

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('people.addTitle')}
      footer={
        <>
          {save.isError && (
            <p role="alert" className="mb-2 text-center text-sm text-danger">
              {t('people.saveError')}
            </p>
          )}
          <button
            type="submit"
            form="add-person"
            disabled={!name.trim() || save.isPending}
            className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50"
          >
            {save.isPending ? t('studio.saving') : t('people.save')}
          </button>
        </>
      }
    >
      <form id="add-person" onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('people.name')}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('people.namePlaceholder')}
            maxLength={60}
            autoFocus
            className={field}
          />
        </label>

        <div className="flex flex-col gap-2 text-sm font-medium">
          {t('people.relationship')}
          <div className="flex flex-wrap gap-2">
            {RELATIONSHIPS.map((r) => (
              <button
                key={r.key}
                type="button"
                aria-pressed={relationship === r.key}
                onClick={() => {
                  setRelationship(r.key)
                  setKinship(r.kinship)
                }}
                className={chip(relationship === r.key)}
              >
                {t(`people.rel.${r.key}`)}
              </button>
            ))}
          </div>
        </div>

        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('people.kinship')}
          <input
            value={kinship}
            onChange={(e) => setKinship(e.target.value)}
            placeholder={t('people.kinshipPlaceholder')}
            maxLength={20}
            className={field}
          />
          <span className="text-xs font-normal text-muted">{t('people.kinshipHelp')}</span>
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium">
          <span>
            {t('people.birthday')} <span className="font-normal text-muted">({t('people.optional')})</span>
          </span>
          <input type="date" value={birthday} onChange={(e) => setBirthday(e.target.value)} className={field} />
          <span className="text-xs font-normal text-muted">{t('people.birthdayHelp')}</span>
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium">
          <span>
            {t('people.interests')} <span className="font-normal text-muted">({t('people.optional')})</span>
          </span>
          <input
            value={interests}
            onChange={(e) => setInterests(e.target.value)}
            placeholder={t('people.interestsPlaceholder')}
            className={field}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium">
          <span>
            {t('people.email')} <span className="font-normal text-muted">({t('people.optional')})</span>
          </span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            maxLength={120}
            placeholder="ten@gmail.com"
            className={field}
          />
          <span className="text-xs font-normal text-muted">{t('people.emailHelp')}</span>
        </label>

        <div className="flex flex-col gap-2 text-sm font-medium">
          {t('people.area')}
          <div className="flex flex-wrap gap-2">
            {AREAS.map((a) => (
              <button key={a} type="button" aria-pressed={area === a} onClick={() => setArea(a)} className={chip(area === a)}>
                {t(`people.areas.${a}`)}
              </button>
            ))}
            <button type="button" aria-pressed={area === ''} onClick={() => setArea('')} className={chip(area === '')}>
              {t('people.areas.other')}
            </button>
          </div>
          {area === '' && <span className="text-xs font-normal text-muted">{t('people.areaOtherHelp')}</span>}
        </div>

        <label className="flex flex-col gap-1 text-sm font-medium">
          <span>
            {t('people.address')} <span className="font-normal text-muted">({t('people.optional')})</span>
          </span>
          <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} className={field} />
        </label>
      </form>
    </Sheet>
  )
}
