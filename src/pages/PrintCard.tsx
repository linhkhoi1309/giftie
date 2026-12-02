import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { CardRenderer } from '../components/card/CardRenderer'
import { ApiFailure, api } from '../lib/api'

// The card as the shop prints it (partner portal "In thiệp"): one card per page at 12 × 15 cm (the templates are
// 4:5), no margins, colours kept. The browser's print dialog prints it or saves it as a PDF of exactly that size;
// nothing but the card is printed.
const PRINT_CSS = `
@page { size: 120mm 150mm; margin: 0; }
@media print {
  html, body { background: #fff !important; }
  body * { visibility: hidden !important; }
  .print-card, .print-card * { visibility: visible !important; }
  .print-card {
    position: fixed !important; left: 0; top: 0; width: 120mm !important; max-width: none !important;
    margin: 0 !important; border-radius: 0 !important; box-shadow: none !important;
  }
  .print-card * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`

export default function PrintCardPage() {
  const { slug = '' } = useParams()
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['public-card', slug],
    queryFn: () => api('GET /public/cards/:slug', { params: { slug } }),
  })
  const data = query.data

  useEffect(() => {
    if (data) document.title = t('printCard.title', { name: data.recipientName || data.fromName })
  }, [data, t])

  if (query.isPending) return <div className="grid flex-1 place-items-center bg-canvas p-8 text-muted">…</div>
  if (query.isError || !data) {
    const notFound = query.error instanceof ApiFailure && query.error.status === 404
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-canvas p-8 text-center">
        <p className="text-5xl" aria-hidden>
          💌
        </p>
        <p className="font-semibold">{notFound ? t('public.notFound') : t('states.errorTitle')}</p>
      </div>
    )
  }

  const { card } = data
  return (
    <div className="flex flex-1 flex-col items-center gap-5 bg-canvas px-4 py-8">
      <style>{PRINT_CSS}</style>
      <div className="flex w-full max-w-[480px] flex-col gap-2 text-center">
        <h1 className="text-lg font-bold">🖨️ {t('printCard.heading')}</h1>
        <p className="text-sm text-muted">
          {t('printCard.for', { name: data.recipientName || '—' })} · {t('printCard.size')}
        </p>
        <button
          type="button"
          onClick={() => window.print()}
          className="mt-1 h-12 rounded-full bg-brand font-semibold text-white shadow-raised"
        >
          🖨️ {t('printCard.print')}
        </button>
        <p className="text-xs text-muted">{t('printCard.pdfHint')}</p>
      </div>
      <div className="print-card w-full max-w-[480px] overflow-hidden rounded-2xl shadow-raised">
        <CardRenderer templateId={card.templateId} message={card.message} style={card.style} fromNames={card.fromNames} />
      </div>
    </div>
  )
}
