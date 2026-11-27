import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { CardRenderer } from '../components/card/CardRenderer'
import { ApiFailure, api } from '../lib/api'
import { saveCardImage } from '../lib/cardExport'
import { formatVnd } from '../lib/format'

type Stage = 'closed' | 'opening' | 'open'

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// The recipient's e-card (DESIGN.md §4.13), no login: envelope → tap → flap opens, card slides out → full card
// with "From Khôi" and Save image.
export default function PublicCardPage() {
  const { slug = '' } = useParams()
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['public-card', slug],
    queryFn: () => api('GET /public/cards/:slug', { params: { slug } }),
  })
  const [stage, setStage] = useState<Stage>(() => (reducedMotion() ? 'open' : 'closed'))
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const data = query.data

  useEffect(() => {
    if (data) document.title = t('public.title', { name: data.fromName })
  }, [data, t])

  useEffect(() => {
    if (stage !== 'opening') return
    const timer = setTimeout(() => setStage('open'), 1500)
    return () => clearTimeout(timer)
  }, [stage])

  async function save() {
    if (!cardRef.current || !data) return
    setSaving(true)
    setSaveError(false)
    try {
      await saveCardImage(cardRef.current, `thiep-${data.fromName}.png`)
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }

  if (query.isPending)
    return (
      <div className="grid flex-1 place-items-center bg-canvas p-8">
        <div className="aspect-[3/2] w-[min(300px,80vw)] animate-pulse rounded-2xl bg-brand-soft" />
      </div>
    )

  if (query.isError || !data) {
    const notFound = query.error instanceof ApiFailure && query.error.status === 404
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-canvas p-8 text-center">
        <p className="text-5xl" aria-hidden>
          💌
        </p>
        <h1 className="text-xl font-bold">{notFound ? t('public.notFound') : t('states.errorTitle')}</h1>
        <p className="text-muted">{notFound ? t('public.notFoundBody') : t('states.errorBody')}</p>
        {!notFound && (
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="mt-2 h-11 rounded-full bg-brand px-5 font-semibold text-white"
          >
            {t('agent.retry')}
          </button>
        )}
      </div>
    )
  }

  const { card, fromName, recipientName, transferAmount } = data

  return (
    <div className="flex flex-1 flex-col items-center gap-6 bg-gradient-to-b from-brand-soft to-canvas px-5 py-10">
      <p className="text-center font-medium text-muted">{t('public.fromLine', { name: fromName })}</p>

      {stage !== 'open' ? (
        <Envelope
          opening={stage === 'opening'}
          onOpen={() => setStage('opening')}
          label={t('public.forName', { name: recipientName })}
          card={<CardRenderer templateId={card.templateId} message={card.message} style={card.style} />}
        />
      ) : (
        <>
          <div className="w-full max-w-[400px] animate-[card-in_500ms_cubic-bezier(.2,.8,.2,1)]">
            <CardRenderer
              ref={cardRef}
              templateId={card.templateId}
              message={card.message}
              style={card.style}
              fromNames={card.fromNames}
              className="rounded-2xl shadow-raised"
            />
          </div>

          {transferAmount ? (
            <p className="rounded-full bg-success-soft px-4 py-2 text-center font-semibold text-success">
              🧧 {t('public.transfer', { amount: formatVnd(transferAmount), name: fromName })}
            </p>
          ) : null}

          <div className="flex w-full max-w-[400px] flex-col gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="h-12 rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-60"
            >
              {saving ? t('public.saving') : `💾 ${t('public.save')}`}
            </button>
            {saveError && (
              <p role="alert" className="text-center text-sm text-danger">
                {t('public.saveError')}
              </p>
            )}
            {!reducedMotion() && (
              <button type="button" onClick={() => setStage('closed')} className="h-10 text-sm font-semibold text-brand">
                ↺ {t('public.replay')}
              </button>
            )}
          </div>

          <Link to="/" className="mt-auto text-sm text-muted underline">
            🎁 {t('public.madeWith')}
          </Link>
        </>
      )}
    </div>
  )
}

// CSS envelope: back, the card inside, the front pocket, and the flap that flips open on top.
function Envelope({
  opening,
  onOpen,
  label,
  card,
}: {
  opening: boolean
  onOpen: () => void
  label: string
  card: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6">
      <button
        type="button"
        onClick={onOpen}
        disabled={opening}
        aria-label={t('public.tapToOpen')}
        className="relative mt-24 aspect-[3/2] w-[min(300px,80vw)] [perspective:900px] disabled:cursor-default"
      >
        {/* back */}
        <span className="absolute inset-0 rounded-xl bg-[#e9b9d2] shadow-raised" />
        {/* the card, sliding up out of the pocket */}
        <span
          className="absolute bottom-[5%] left-[26%] w-[48%] overflow-hidden rounded-md shadow-card transition-transform duration-700 ease-out"
          style={{ transform: opening ? 'translateY(-78%)' : 'translateY(0)', transitionDelay: opening ? '450ms' : '0ms' }}
        >
          {card}
        </span>
        {/* front pocket with a V notch at the top */}
        <span
          className="absolute inset-0 flex items-end justify-center rounded-xl bg-[#f6d6e6] pb-[9%]"
          style={{ clipPath: 'polygon(0 0, 50% 52%, 100% 0, 100% 100%, 0 100%)' }}
        >
          <span className="font-serif text-xl font-semibold text-brand italic">{label}</span>
        </span>
        {/* flap: in front while closed, flips up and goes behind the card */}
        <span
          className="absolute inset-x-0 top-0 h-[62%] origin-top transition-[transform,z-index] duration-500 ease-in-out"
          style={{
            transform: opening ? 'rotateX(180deg)' : 'rotateX(0deg)',
            zIndex: opening ? 0 : 3,
            transitionDelay: opening ? '0ms, 250ms' : '0ms',
          }}
        >
          <span
            className="absolute inset-0 rounded-t-xl bg-[#efc4da]"
            style={{ clipPath: 'polygon(0 0, 100% 0, 50% 100%)' }}
          />
          <span
            className={`absolute top-[78%] left-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-brand text-lg text-white shadow-card transition-opacity duration-200 ${
              opening ? 'opacity-0' : ''
            }`}
          >
            ♥
          </span>
        </span>
      </button>
      <p className={`font-semibold text-brand transition-opacity ${opening ? 'opacity-0' : 'animate-pulse'}`}>
        {t('public.tapToOpen')}
      </p>
    </div>
  )
}
