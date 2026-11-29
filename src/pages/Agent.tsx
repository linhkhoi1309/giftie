import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { BlockView } from '../components/chat/BlockView'
import { ContextChip, SuggestionChips } from '../components/chat/Chips'
import { Composer } from '../components/chat/Composer'
import { ProgressSteps } from '../components/chat/ProgressSteps'
import { TracePanel } from '../components/sheets/TracePanel'
import { SparklesIcon } from '../components/shell/icons'
import { PageHeader } from '../components/shell/TopBar'
import { useOnline } from '../lib/useOnline'
import { type AssistantTurn, type ChatItem, useAgentChat } from '../lib/useAgentChat'
import type { AgentContext, UiBlock } from '../shared/contracts'

// Deep links (K4.4) open /agent?recipientId=…&label=Mẹ&q=… : the record becomes a context chip, q prefills the input.
function useDeepLinkContext() {
  const [params, setParams] = useSearchParams()
  const context: AgentContext | undefined = useMemo(() => {
    const c: AgentContext = {
      recipientId: params.get('recipientId') ?? undefined,
      occasionId: params.get('occasionId') ?? undefined,
      fundId: params.get('fundId') ?? undefined,
    }
    return c.recipientId || c.occasionId || c.fundId ? c : undefined
  }, [params])
  const clear = () => setParams({}, { replace: true })
  return { context, label: params.get('label') ?? '', prefill: params.get('q') ?? '', clear }
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="ml-auto max-w-[85%] rounded-3xl rounded-br-md bg-brand px-4 py-2.5 whitespace-pre-wrap text-white">{text}</div>
  )
}

function AssistantTurnView({
  turn,
  busy,
  giftFlow,
  onSend,
  onRetry,
  onTrace,
}: {
  turn: AssistantTurn
  busy: boolean
  giftFlow: boolean
  onSend: (text: string) => void
  onRetry: () => void
  onTrace: () => void
}) {
  const { t } = useTranslation()
  const thinking = turn.status === 'streaming' && !turn.steps.length && !turn.parts.length
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2 text-brand">
        <SparklesIcon size={18} />
        {thinking && <span className="text-sm text-muted">{t('agent.thinking')}</span>}
      </div>
      <ProgressSteps steps={turn.steps} onOpen={onTrace} />
      {turn.parts.map((part, i) =>
        part.type === 'text' ? (
          <p key={i} className="max-w-[92%] rounded-3xl rounded-tl-md bg-surface px-4 py-2.5 whitespace-pre-wrap shadow-card">
            {part.text}
          </p>
        ) : (
          <BlockView key={part.block.blockId} block={part.block} disabled={busy} hideTransfer={giftFlow} onSend={onSend} />
        ),
      )}
      {turn.status === 'error' && (
        <div className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] bg-danger-soft px-4 py-3 text-sm text-danger">
          <span>
            {turn.error?.code === 'throttled' || turn.error?.code === 'rate_limited'
              ? t('agent.errorBusy')
              : turn.error?.message || t('agent.errorGeneric')}
          </span>
          {turn.error?.retryable && (
            <button type="button" onClick={onRetry} className="shrink-0 rounded-full bg-danger px-3 py-1.5 font-semibold text-white">
              {t('agent.retry')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function EmptyState({ onSend, starters }: { onSend: (text: string) => void; starters: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="grid size-16 place-items-center rounded-full bg-brand-soft text-brand">
        <SparklesIcon size={30} />
      </div>
      <div>
        <p className="text-lg font-semibold">{t('agent.emptyTitle')}</p>
        <p className="mt-1 text-sm text-muted">{t('agent.emptyBody')}</p>
      </div>
      {starters && (
        <SuggestionChips suggestions={[t('agent.starter1'), t('agent.starter2'), t('agent.starter3')]} onSend={onSend} />
      )}
    </div>
  )
}

const BUDGET_QUESTION = /ngân sách|bao nhiêu tiền|budget|how much/i
const CARD_QUESTION = /thiệp|\bcard\b/i
const SLOT_MESSAGE = /^(giao|deliver)\b/i

// Suggestions are offered only under the latest finished turn, from its last block that has any. When the agent
// ends on a common question without offering replies (budget, whether to add a card), the app offers them.
function latestSuggestions(items: ChatItem[], t: (key: string) => string): string[] {
  const last = items.at(-1)
  if (!last || last.role !== 'assistant' || last.status !== 'done') return []
  for (let i = last.parts.length - 1; i >= 0; i--) {
    const p = last.parts[i]
    if (p.type === 'block' && p.block.suggestions?.length) return p.block.suggestions
  }
  const lastText = last.parts.findLast((p) => p.type === 'text')
  const text = lastText?.type === 'text' ? lastText.text : ''
  if (!text.includes('?')) return []
  const shown = (kind: string) => last.parts.some((p) => p.type === 'block' && p.block.kind === kind)
  if (BUDGET_QUESTION.test(text) && !shown('gift_options'))
    return [t('agent.budgetChip1'), t('agent.budgetChip2'), t('agent.budgetChip3'), t('agent.budgetChip4')]
  if (CARD_QUESTION.test(text) && !shown('card_preview') && !shown('approval') && !shown('slot_picker'))
    return [t('agent.cardChip1'), t('agent.cardChip2'), t('agent.cardChip3')]
  return []
}

// A delivery slot picker the user hasn't answered yet (no slot message or approval after it), when the latest
// turn moved on to the card: shown again under it so the next step isn't buried above (usability test 29/11)
function pendingSlotPicker(items: ChatItem[]): Extract<UiBlock, { kind: 'slot_picker' }> | undefined {
  const last = items.at(-1)
  if (!last || last.role !== 'assistant' || last.status !== 'done') return undefined
  if (!last.parts.some((p) => p.type === 'block' && p.block.kind === 'card_preview')) return undefined
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (item.role === 'user') {
      if (SLOT_MESSAGE.test(item.text.trim())) return undefined
      continue
    }
    if (item.parts.some((p) => p.type === 'block' && p.block.kind === 'approval')) return undefined
    const slot = item.parts.findLast((p) => p.type === 'block' && p.block.kind === 'slot_picker')
    if (slot?.type === 'block' && slot.block.kind === 'slot_picker') return slot.block
  }
  return undefined
}

// The Agent screen (DESIGN.md §4.3, PLAN.md K1.4).
export default function AgentPage() {
  const { t } = useTranslation()
  const online = useOnline()
  const { items, send, retry, streaming } = useAgentChat()
  const deepLink = useDeepLinkContext()
  const bottomRef = useRef<HTMLDivElement>(null)
  const busy = streaming || !online
  const [traceTurnId, setTraceTurnId] = useState<string | null>(null)
  const traceTurn = items.find((i): i is AssistantTurn => i.id === traceTurnId && i.role === 'assistant')
  // Header button: the latest turn that used any tools
  const lastWithSteps = items.findLast((i): i is AssistantTurn => i.role === 'assistant' && i.steps.length > 0)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [items])

  const onSend = (text: string) => send(text, deepLink.context)
  const suggestions = latestSuggestions(items, t)
  const slotAgain = pendingSlotPicker(items)
  // A gift was priced in this chat, so its card belongs to that gift (no "send money with it")
  const giftFlow = items.some(
    (i) => i.role === 'assistant' && i.parts.some((p) => p.type === 'block' && p.block.kind === 'price_breakdown'),
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={t('app.name')}
        action={
          lastWithSteps && (
            <button
              type="button"
              onClick={() => setTraceTurnId(lastWithSteps.id)}
              className="mr-1 h-9 shrink-0 rounded-full border border-brand/30 px-3 text-sm font-semibold text-brand hover:bg-brand-soft"
            >
              🔎 {t('trace.open')}
            </button>
          )
        }
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4" aria-live="polite">
        {items.length === 0 ? (
          <EmptyState onSend={onSend} starters={!deepLink.prefill && !deepLink.context} />
        ) : (
          <div className="flex flex-col gap-4">
            {items.map((item) =>
              item.role === 'user' ? (
                <UserBubble key={item.id} text={item.text} />
              ) : (
                <AssistantTurnView
                  key={item.id}
                  turn={item}
                  busy={busy}
                  giftFlow={giftFlow}
                  onSend={onSend}
                  onRetry={() => retry(item.id)}
                  onTrace={() => setTraceTurnId(item.id)}
                />
              ),
            )}
            {slotAgain && (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium text-brand">👇 {t('agent.pickSlotAgain')}</p>
                <BlockView block={{ ...slotAgain, blockId: `${slotAgain.blockId}-again` }} disabled={busy} onSend={onSend} />
              </div>
            )}
            <SuggestionChips suggestions={suggestions} disabled={busy} onSend={onSend} />
          </div>
        )}
        <div ref={bottomRef} />
      </div>
      <Composer
        onSend={onSend}
        disabled={busy}
        initialText={deepLink.prefill}
        chips={deepLink.context && deepLink.label ? <ContextChip label={deepLink.label} onRemove={deepLink.clear} /> : undefined}
      />
      <TracePanel open={!!traceTurn} onClose={() => setTraceTurnId(null)} steps={traceTurn?.steps ?? []} />
    </div>
  )
}
