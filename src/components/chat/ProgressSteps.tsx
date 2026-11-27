import { useTranslation } from 'react-i18next'
import { formatSeconds } from '../../lib/format'
import type { StepState } from '../../lib/useAgentChat'

function StepIcon({ status }: { status: StepState['status'] }) {
  if (status === 'running')
    return <span className="size-3.5 animate-spin rounded-full border-2 border-brand/30 border-t-brand" aria-hidden />
  if (status === 'error') return <span className="text-danger" aria-hidden>✕</span>
  return <span className="text-success" aria-hidden>✓</span>
}

// Live tool steps for one agent turn (DESIGN.md §4.3). Tapping opens the trace panel.
export function ProgressSteps({ steps, onOpen }: { steps: StepState[]; onOpen?: () => void }) {
  const { t, i18n } = useTranslation()
  if (!steps.length) return null
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      aria-label={t('agent.stepsLabel')}
      className="flex w-full flex-col gap-1 rounded-xl px-1 py-1 text-left text-[13px] text-muted enabled:hover:bg-brand-soft"
    >
      {steps.map((s) => (
        <span key={s.stepId} className="flex items-center gap-2">
          <span className="grid w-4 place-items-center">
            <StepIcon status={s.status} />
          </span>
          <span className={s.status === 'running' ? 'text-ink' : ''}>{s.label}</span>
          {s.ms !== undefined && <span className="text-[11px] opacity-60">{formatSeconds(s.ms, i18n.language)}s</span>}
        </span>
      ))}
    </button>
  )
}
