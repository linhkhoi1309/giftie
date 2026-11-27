import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { LinkVerdictCard } from '../components/chat/LinkVerdictCard'
import { PageHeader } from '../components/shell/TopBar'
import { api } from '../lib/api'

// Real-looking scam samples for the demo and the judges (made-up domains, no real brand pages)
const EXAMPLES = [
  'Chúc mừng! Bạn nhận được quà sinh nhật từ MoMo. Nhận ngay trong 5 phút: https://m0mo-quatang.xyz/nhan-qua',
  'https://bit.ly/3qua-tet',
  'https://www.momo.vn/khuyen-mai',
]

// Link checker (DESIGN.md §4.12, P2): paste a link or a whole message ("you received a gift, click to claim") and
// get a verdict with reasons before you tap it.
export default function CheckLinkPage() {
  const { t } = useTranslation()
  const [input, setInput] = useState('')
  const check = useMutation({
    mutationFn: (text: string) => {
      const url = text.match(/https?:\/\/\S+/i)?.[0] ?? text.trim()
      return api('POST /link-check', { body: { url, text } })
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (input.trim() && !check.isPending) check.mutate(input)
  }

  return (
    <>
      <PageHeader title={t('linkCheck.title')} />
      <div className="flex flex-col gap-4 p-4">
        <p className="text-sm text-muted">{t('linkCheck.intro')}</p>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <textarea
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              if (check.data || check.isError) check.reset()
            }}
            rows={4}
            placeholder={t('linkCheck.placeholder')}
            aria-label={t('linkCheck.placeholder')}
            className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base"
          />
          <button
            type="submit"
            disabled={!input.trim() || check.isPending}
            className="h-12 rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50 disabled:shadow-none"
          >
            {check.isPending ? t('linkCheck.checking') : `🔍 ${t('linkCheck.check')}`}
          </button>
        </form>

        {check.isError && (
          <p role="alert" className="text-sm text-danger">
            {t('agent.errorGeneric')}
          </p>
        )}
        {check.data && <LinkVerdictCard url={check.data.url} verdict={check.data.verdict} reasons={check.data.reasons} />}

        {!check.data && (
          <section className="flex flex-col gap-2">
            <h2 className="px-1 text-sm font-semibold text-muted uppercase">{t('linkCheck.tryExample')}</h2>
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => {
                  setInput(ex)
                  check.mutate(ex)
                }}
                className="rounded-xl border border-line bg-surface px-3 py-2.5 text-left text-sm break-all"
              >
                {ex}
              </button>
            ))}
          </section>
        )}

        <p className="rounded-xl bg-brand-soft px-3 py-2.5 text-xs">🛡️ {t('linkCheck.tip')}</p>
      </div>
    </>
  )
}
