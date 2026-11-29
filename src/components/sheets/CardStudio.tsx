import { useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { features } from '../../features'
import { api } from '../../lib/api'
import { cardTemplates, findTemplate, templatesFor } from '../../lib/cardTemplates'
import { pickThemeBackground, themeFor, type CardTheme } from '../../lib/cardTheme'
import { useMe, useRecipient } from '../../lib/queries'
import type {
  CardLanguage,
  CardLength,
  CardMode,
  CardOption,
  CardRefine,
  CardStyle,
  ComposeCardRequest,
  OccasionType,
} from '../../shared/contracts'
import { CardRenderer } from '../card/CardRenderer'
import { Sheet } from './Sheet'

export interface CardDraft {
  templateId: string
  message: string
  style: CardStyle
  mode: CardMode
  language: CardLanguage
}

interface CardStudioProps {
  open: boolean
  onClose: () => void
  title: string
  initial: Partial<CardDraft> & { templateId: string; options?: CardOption[] }
  cardId?: string // saved with PATCH /cards/:id on "Use this card"; without it the draft is only handed back
  recipientId?: string
  occasionType?: OccasionType
  onUse: (card: CardDraft) => void
}

const STYLES: { id: CardStyle; icon: string }[] = [
  { id: 'wishes', icon: '💐' },
  { id: 'luc_bat', icon: '📜' },
  { id: 'cau_doi', icon: '🧧' },
  { id: 'funny', icon: '😄' },
  { id: 'formal', icon: '🎩' },
  { id: 'romantic', icon: '💌' },
]
const MODES: CardMode[] = ['own', 'polish', 'ai']
const REFINES: CardRefine[] = ['shorter', 'funnier', 'add_name']

// Card studio (DESIGN.md §4.4). Mounted fresh on every open, so it always starts from `initial`.
export function CardStudio(props: CardStudioProps) {
  return props.open ? <Studio {...props} /> : null
}

function Studio({ onClose, title, initial, cardId, recipientId, occasionType, onUse }: CardStudioProps) {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const recipient = useRecipient(recipientId ?? '')

  const [mode, setMode] = useState<CardMode>(initial.mode ?? (initial.options?.length ? 'ai' : 'own'))
  const [message, setMessage] = useState(initial.message ?? '')
  const [cardStyle, setCardStyle] = useState<CardStyle>(initial.style ?? 'wishes')
  const [templateId, setTemplateId] = useState(initial.templateId)
  const [language, setLanguage] = useState<CardLanguage>(initial.language ?? 'vi')
  const [genStyle, setGenStyle] = useState<CardStyle>(initial.style ?? 'wishes') // style chips for Polish / AI
  const [length, setLength] = useState<CardLength>('medium')
  const [draft, setDraft] = useState('')
  const [memoryIds, setMemoryIds] = useState<string[]>([])
  const [options, setOptions] = useState<CardOption[]>(initial.options ?? [])
  const [picked, setPicked] = useState(() => (initial.options ?? []).findIndex((o) => o.message === initial.message))
  const [allBackgrounds, setAllBackgrounds] = useState(false)
  const [themed, setThemed] = useState<string | null>(null) // the theme "✨" last matched, shown under the grid

  const memories = recipient.data?.memories ?? []
  const occasion = findTemplate(templateId).occasion
  const backgrounds = allBackgrounds ? cardTemplates : templatesFor(occasion)

  // "✨" (K4.12): another pre-made background in the theme the card's words point to ("lì xì" → Tết)
  function matchTheme() {
    const id = pickThemeBackground(themeFor(`${message} ${draft} ${title}`, occasionType ?? (occasion as CardTheme)), templateId)
    setTemplateId(id)
    setAllBackgrounds(false)
    setThemed(findTemplate(id).label[i18n.language === 'en' ? 'en' : 'vi'])
  }

  const compose = useMutation({ mutationFn: (body: ComposeCardRequest) => api('POST /cards/compose', { body }) })
  const save = useMutation({
    mutationFn: async (card: CardDraft) => {
      if (cardId) await api('PATCH /cards/:id', { params: { id: cardId }, body: card })
      return card
    },
    onSuccess: (card) => {
      onUse(card)
      onClose()
    },
  })

  const request = (extra: Partial<ComposeCardRequest>): ComposeCardRequest => ({
    recipientId,
    occasionType,
    mode,
    style: genStyle,
    length,
    language,
    memories: memories.filter((m) => memoryIds.includes(m.id)).map((m) => m.text),
    ...extra,
  })

  const pick = (list: CardOption[], i: number) => {
    setOptions(list)
    setPicked(i)
    if (list[i]) {
      setMessage(list[i].message)
      setCardStyle(list[i].style)
    }
  }

  const generate = () =>
    compose.mutate(request(mode === 'polish' ? { draft } : {}), { onSuccess: (r) => pick(r.options, 0) })

  const refine = (kind: CardRefine) =>
    compose.mutate(request({ refine: kind, draft: message, style: cardStyle }), {
      onSuccess: (r) => pick(r.options, 0),
    })

  const fixSpelling = () =>
    compose.mutate(request({ refine: 'fix_spelling', draft: message }), {
      onSuccess: (r) => r.options[0] && setMessage(r.options[0].message),
    })

  const canUse = message.trim().length > 0 && !save.isPending

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          {save.isError && (
            <p role="alert" className="mb-2 text-center text-sm text-danger">
              {t('studio.saveError')}
            </p>
          )}
          <button
            type="button"
            disabled={!canUse}
            onClick={() => save.mutate({ templateId, message: message.trim(), style: cardStyle, mode, language })}
            className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50 disabled:shadow-none"
          >
            {save.isPending ? t('studio.saving') : t('studio.use')}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="mx-auto w-[min(62%,240px)]">
          <CardRenderer
            templateId={templateId}
            message={message}
            style={cardStyle}
            fromNames={me.data ? [me.data.name] : []}
            placeholder={t('studio.previewPlaceholder')}
            className="rounded-xl shadow-card"
          />
        </div>

        <Field label={t('studio.message')}>
          <div
            role="radiogroup"
            aria-label={t('studio.message')}
            className="grid grid-cols-3 gap-1 rounded-full bg-canvas p-1"
          >
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={`min-h-10 rounded-full px-2 text-sm font-medium ${
                  mode === m ? 'bg-surface text-brand shadow-card' : 'text-muted'
                }`}
              >
                {t(`studio.mode.${m}`)}
              </button>
            ))}
          </div>
        </Field>

        {mode === 'own' && (
          <div className="flex flex-col gap-1.5">
            <textarea
              value={message}
              onChange={(e) => {
                setMessage(e.target.value)
                setCardStyle('wishes') // own text keeps its line breaks but wraps like prose
              }}
              rows={4}
              placeholder={t('studio.ownPlaceholder')}
              aria-label={t('studio.mode.own')}
              className="w-full rounded-xl border border-line px-3 py-2.5 text-base"
            />
            <button
              type="button"
              onClick={fixSpelling}
              disabled={!message.trim() || compose.isPending}
              className="self-start text-sm font-semibold text-brand disabled:opacity-50"
            >
              {compose.isPending ? t('studio.fixing') : `✓ ${t('studio.fixSpelling')}`}
            </button>
          </div>
        )}

        {mode !== 'own' && (
          <>
            {mode === 'polish' && (
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={3}
                placeholder={t('studio.polishPlaceholder')}
                aria-label={t('studio.mode.polish')}
                className="w-full rounded-xl border border-line px-3 py-2.5 text-base"
              />
            )}

            <Field label={t('studio.style')}>
              <div className="flex flex-wrap gap-2">
                {STYLES.map((s) => (
                  <Chip key={s.id} active={genStyle === s.id} onClick={() => setGenStyle(s.id)}>
                    {s.icon} {t(`cardStyle.${s.id}`)}
                  </Chip>
                ))}
              </div>
            </Field>

            {mode === 'ai' && (
              <>
                <div className="flex flex-wrap gap-x-6 gap-y-3">
                  <Field label={t('studio.length')}>
                    <Toggle<CardLength>
                      value={length}
                      onChange={setLength}
                      items={[
                        ['short', t('studio.short')],
                        ['medium', t('studio.medium')],
                      ]}
                    />
                  </Field>
                  <Field label={t('studio.language')}>
                    <Toggle<CardLanguage>
                      value={language}
                      onChange={setLanguage}
                      items={[
                        ['vi', 'VI'],
                        ['en', 'EN'],
                        ['both', t('studio.both')],
                      ]}
                    />
                  </Field>
                </div>
                {memories.length > 0 && (
                  <Field label={t('studio.memory')}>
                    <div className="flex flex-wrap gap-2">
                      {memories.map((m) => {
                        const on = memoryIds.includes(m.id)
                        return (
                          <Chip
                            key={m.id}
                            active={on}
                            onClick={() =>
                              setMemoryIds(on ? memoryIds.filter((id) => id !== m.id) : [...memoryIds, m.id])
                            }
                          >
                            <span className="block max-w-[15rem] truncate">{m.text}</span>
                          </Chip>
                        )
                      })}
                    </div>
                  </Field>
                )}
              </>
            )}

            <button
              type="button"
              onClick={generate}
              disabled={compose.isPending || (mode === 'polish' && !draft.trim())}
              className="h-11 rounded-full border border-brand bg-brand-soft font-semibold text-brand disabled:opacity-50"
            >
              {compose.isPending ? t('studio.writing') : `✨ ${t('studio.generate')}`}
            </button>
          </>
        )}

        {compose.isError && (
          <p
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger"
          >
            {t('studio.composeError')}
            <button type="button" onClick={() => compose.reset()} className="font-semibold">
              OK
            </button>
          </p>
        )}

        {mode !== 'own' && (compose.isPending || options.length > 0) && (
          <Field label={t('studio.options')}>
            {compose.isPending ? (
              <div className="flex flex-col gap-2" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded-xl bg-canvas" />
                ))}
              </div>
            ) : (
              <div role="radiogroup" aria-label={t('studio.options')} className="flex flex-col gap-2">
                {options.map((o, i) => (
                  <button
                    key={`${i}-${o.message}`}
                    type="button"
                    role="radio"
                    aria-checked={picked === i}
                    onClick={() => pick(options, i)}
                    className={`flex gap-3 rounded-xl border px-3 py-2.5 text-left text-sm ${
                      picked === i ? 'border-brand bg-brand-soft' : 'border-line'
                    }`}
                  >
                    <span
                      className={`mt-0.5 size-4 shrink-0 rounded-full border-2 ${
                        picked === i ? 'border-brand bg-brand shadow-[inset_0_0_0_2px_white]' : 'border-line'
                      }`}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-4 whitespace-pre-line">{o.message}</span>
                      {o.verseChecked && (
                        <span className="mt-1 inline-block rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
                          ✓ {t('studio.verseChecked')}
                        </span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Field>
        )}

        {mode !== 'own' && message && !compose.isPending && (
          <>
            <Field label={t('studio.edit')}>
              <textarea
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value)
                  setPicked(-1)
                }}
                rows={Math.min(6, message.split('\n').length + 1)}
                className="w-full rounded-xl border border-line px-3 py-2.5 text-base"
              />
            </Field>
            <Field label={t('studio.refine')}>
              <div className="flex flex-wrap gap-2">
                {REFINES.map((r) => (
                  <Chip key={r} onClick={() => refine(r)}>
                    {t(`studio.refineAction.${r}`, { name: recipient.data?.name ?? '' })}
                  </Chip>
                ))}
              </div>
            </Field>
          </>
        )}

        <Field label={t('studio.background')}>
          <div className="grid grid-cols-4 gap-2">
            {backgrounds.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setTemplateId(b.id)}
                aria-label={`${b.label.vi} · ${b.layout}`}
                aria-pressed={templateId === b.id}
                className={`overflow-hidden rounded-lg ring-offset-2 ${templateId === b.id ? 'ring-2 ring-brand' : 'ring-1 ring-line'}`}
              >
                <img src={b.url} alt="" className="aspect-[4/5] w-full" loading="lazy" />
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            {features.aiBackgrounds && (
              <button
                type="button"
                onClick={matchTheme}
                className="min-h-9 rounded-full border border-brand/30 bg-brand-soft px-3 text-sm font-semibold text-brand"
              >
                ✨ {t('studio.themeBackground')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setAllBackgrounds(!allBackgrounds)}
              className="text-sm font-semibold text-brand"
            >
              {allBackgrounds ? t('studio.fewerBackgrounds') : t('studio.moreBackgrounds')}
            </button>
          </div>
          {themed && <p className="mt-1 text-xs text-muted">{t('studio.themePicked', { theme: themed })}</p>}
        </Field>
      </div>
    </Sheet>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold">{label}</p>
      {children}
    </div>
  )
}

function Chip({ active, onClick, children }: { active?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-9 rounded-full border px-3 py-1.5 text-sm font-medium ${
        active ? 'border-brand bg-brand text-white' : 'border-line bg-surface text-ink'
      }`}
    >
      {children}
    </button>
  )
}

function Toggle<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T
  onChange: (v: T) => void
  items: [T, string][]
}) {
  return (
    <div className="flex gap-1 rounded-full bg-canvas p-1">
      {items.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`min-h-8 rounded-full px-3 text-sm font-medium ${value === v ? 'bg-surface text-brand shadow-card' : 'text-muted'}`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
