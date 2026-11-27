import { useRef, useState, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { saveCardImage } from '../../lib/cardExport'
import { buildGroupCard } from '../../lib/groupCard'
import type { FundDetail } from '../../shared/contracts'
import { CardRenderer } from '../card/CardRenderer'
import { Sheet } from '../sheets/Sheet'

// "Thiệp chung" on the fund detail (P2, K4.11): live preview of the combined card from everyone's wishes,
// full size in a sheet with Save image. It goes out with the gift when the fund orders (B4.8).
export function GroupCardSection({ detail }: { detail: FundDetail }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const full = useRef<HTMLDivElement>(null)
  const card = buildGroupCard(detail.fund, detail.contributions, t('groupCard.fallback'))
  const sent = ['ordered', 'downgraded'].includes(detail.fund.status)

  async function save() {
    if (!full.current) return
    setSaving(true)
    try {
      await saveCardImage(full.current, 'thiep-chung.png')
    } finally {
      setSaving(false)
    }
  }

  const renderer = (ref?: Ref<HTMLDivElement>) => (
    <CardRenderer
      ref={ref}
      templateId={card.templateId}
      message={card.message}
      style="wishes"
      fromNames={card.fromNames}
      className="rounded-xl shadow-card"
    />
  )

  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-sm font-semibold text-muted uppercase">{t('groupCard.title')}</h2>
      <div className="flex gap-4 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
        <button type="button" onClick={() => setOpen(true)} className="w-28 shrink-0" aria-label={t('groupCard.open')}>
          {renderer()}
        </button>
        <div className="flex min-w-0 flex-col justify-center gap-2 text-sm">
          <p className="font-semibold">{t('groupCard.count', { wishes: card.wishCount, people: card.signerCount })}</p>
          <p className="text-muted">{sent ? t('groupCard.sent') : t('groupCard.help')}</p>
          <button type="button" onClick={() => setOpen(true)} className="self-start font-semibold text-brand">
            {t('groupCard.open')} ›
          </button>
        </div>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('groupCard.title')}>
        <div className="flex flex-col items-center gap-4 pb-2">
          <div className="w-full max-w-[340px]">{renderer(full)}</div>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-60"
          >
            {saving ? t('public.saving') : `💾 ${t('public.save')}`}
          </button>
        </div>
      </Sheet>
    </section>
  )
}
