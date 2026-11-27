import { useTranslation } from 'react-i18next'
import { formatSeconds } from '../../lib/format'
import type { StepState } from '../../lib/useAgentChat'
import { Sheet } from './Sheet'

// Tool → icon, so the list scans at a glance. Unknown tools get the gear.
const ICONS: Record<string, string> = {
  get_user_context: '👤',
  get_recipient: '🧠',
  search_catalog: '🔍',
  optimize_vouchers: '🏷️',
  compose_card: '✍️',
  get_delivery_slots: '🚚',
  request_approval: '🧾',
  create_group_fund: '👥',
  get_group_fund: '👥',
  list_upcoming_occasions: '📅',
  create_occasion: '📅',
  get_budget_insight: '📊',
  check_link_safety: '🔗',
}

// "How I did this" (DESIGN.md §4.6): every step of one agent turn in plain words, with its short input → output and
// time, then the safety checks it passed. Built from the streamed step events, so it works while the turn runs.
export function TracePanel({ open, onClose, steps }: { open: boolean; onClose: () => void; steps: StepState[] }) {
  const { t, i18n } = useTranslation()
  const seconds = (ms: number) => formatSeconds(ms, i18n.language)
  const tools = steps.filter((s) => !s.guardrail)
  const checks = steps.filter((s) => s.guardrail)
  const totalMs = steps.reduce((sum, s) => sum + (s.ms ?? 0), 0)

  return (
    <Sheet open={open} onClose={onClose} title={t('trace.title')}>
      <div className="flex flex-col gap-5">
        {steps.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">{t('trace.empty')}</p>
        ) : (
          <p className="text-sm text-muted">
            {t('trace.summary', { count: tools.length, seconds: seconds(totalMs) })}
            {checks.length > 0 && ` · ${t('trace.checksCount', { count: checks.length })}`}
          </p>
        )}

        {tools.length > 0 && (
          <ol className="relative flex flex-col gap-4 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-line">
            {tools.map((s) => (
              <li key={s.stepId} className="relative flex gap-3">
                <span className="z-10 grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft text-base">
                  {s.status === 'running' ? (
                    <span className="size-3.5 animate-spin rounded-full border-2 border-brand/30 border-t-brand" />
                  ) : (
                    (ICONS[s.tool] ?? '⚙️')
                  )}
                </span>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="flex items-baseline justify-between gap-2">
                    <span className={`font-medium ${s.status === 'error' ? 'text-danger' : ''}`}>{s.label}</span>
                    <span className="shrink-0 text-xs text-muted tabular-nums">
                      {s.status === 'running'
                        ? t('trace.running')
                        : s.status === 'error'
                          ? t('trace.failed')
                          : s.ms !== undefined && `${seconds(s.ms)}s`}
                    </span>
                  </p>
                  <p className="font-mono text-[11px] text-muted">{s.tool}</p>
                  {(s.input || s.output) && (
                    <dl className="mt-1.5 flex flex-col gap-1 rounded-lg bg-canvas px-2.5 py-2 text-xs">
                      {s.input && (
                        <div className="flex gap-2">
                          <dt className="w-14 shrink-0 text-muted">{t('trace.input')}</dt>
                          <dd>{s.input}</dd>
                        </div>
                      )}
                      {s.output && (
                        <div className="flex gap-2">
                          <dt className="w-14 shrink-0 text-muted">{t('trace.output')}</dt>
                          <dd className="font-medium">{s.output}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}

        <section className="flex flex-col gap-2 rounded-xl border border-success/30 bg-success-soft p-3">
          <h3 className="text-sm font-semibold text-success">🛡️ {t('trace.safety')}</h3>
          {checks.length > 0 && (
            <ul className="flex flex-col gap-2 text-sm">
              {checks.map((s) => (
                <li key={s.stepId} className="flex flex-col">
                  <span className="flex items-start gap-2">
                    <span className={s.status === 'error' ? 'text-danger' : 'text-success'} aria-hidden>
                      {s.status === 'running' ? '…' : s.status === 'error' ? '✕' : '✓'}
                    </span>
                    <span className="font-medium">{s.label}</span>
                  </span>
                  {s.output && <span className="pl-5 text-xs text-muted">{s.output}</span>}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink/70">{t('trace.safetyNote')}</p>
        </section>
      </div>
    </Sheet>
  )
}
