import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { features } from '../../features'
import { api } from '../../lib/api'
import { formatRelative } from '../../lib/format'
import { useFund } from '../../lib/queries'
import { useCelebrate } from '../../lib/useCelebrate'
import type { UiBlock } from '../../shared/contracts'
import { ApproveFundSheet } from './ApproveFundSheet'
import { Confetti } from './Confetti'
import { FundProgress } from './FundProgress'
import { ShareFundSheet } from './ShareFundSheet'

type GroupFundBlock = Extract<UiBlock, { kind: 'group_fund' }>

// The fund in chat (DESIGN.md §4.3, K3.7): live progress, link + QR, simulate teammates. A fund the agent just
// created needs the organizer's PIN pre-approval first, so that's the only action until then.
export function GroupFundCard({ block }: { block: GroupFundBlock }) {
  const { t, i18n } = useTranslation()
  const fund = useFund(block.fundId)
  const [shareOpen, setShareOpen] = useState(false)
  const [approveOpen, setApproveOpen] = useState(false)
  const simulate = useMutation({ mutationFn: () => api('POST /funds/:id/simulate', { params: { id: block.fundId } }) })

  const f = fund.data?.fund
  const collected = f?.collected ?? block.collected
  const target = f?.targetAmount ?? block.target
  const paid = fund.data?.contributions.filter((c) => c.status === 'paid').length
  const celebrate = useCelebrate(fund.data ? collected >= target : undefined)
  const approved = !!f?.approvalAt
  const collecting = f?.status === 'collecting' || f?.status === 'extended'
  const unpaid = fund.data?.contributions.some((c) => c.status === 'unpaid')

  return (
    <section className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
      {celebrate && <Confetti />}
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold">👥 {block.title}</h3>
        {f && f.status !== 'collecting' && (
          <span className="shrink-0 rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
            {t(`groups.status.${f.status}`)}
          </span>
        )}
      </div>
      <FundProgress collected={collected} target={target} paid={paid} members={f?.openJoin ? undefined : fund.data?.contributions.length} />
      <p className="text-xs text-muted">
        {t('groups.deadline', { when: formatRelative(f?.deadline ?? block.deadline, i18n.language) })}
      </p>

      {f && !approved ? (
        <button
          type="button"
          onClick={() => setApproveOpen(true)}
          className="h-11 rounded-full bg-brand font-semibold text-white shadow-raised"
        >
          🔐 {t('groups.approveCta')}
        </button>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="min-h-10 flex-1 rounded-full bg-brand px-3 text-sm font-semibold text-white"
          >
            🔗 {t('groups.shareAndQr')}
          </button>
          {features.demoTools && collecting && unpaid && (
            <button
              type="button"
              onClick={() => simulate.mutate()}
              disabled={simulate.isPending || simulate.isSuccess}
              className="min-h-10 flex-1 rounded-full border border-brand/30 px-3 text-sm font-semibold text-brand disabled:opacity-50"
            >
              🧪 {t('groups.simulate')}
            </button>
          )}
        </div>
      )}
      <Link to={`/groups/${block.fundId}`} className="text-center text-sm font-semibold text-brand">
        {t('groups.viewDetail')} ›
      </Link>

      {f && (
        <>
          <ShareFundSheet open={shareOpen} onClose={() => setShareOpen(false)} title={f.title} slug={f.publicSlug} />
          <ApproveFundSheet open={approveOpen} onClose={() => setApproveOpen(false)} fund={f} />
        </>
      )}
    </section>
  )
}
