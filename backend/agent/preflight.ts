import type { AgentEvent, Language, UiBlock } from '../../src/shared/contracts'
import { applyGuardrail, maskSecrets } from '../shared/moderation'
import type { TraceRow } from './loop'
import { autoCheckLink } from './tools'

// Checks that run on the user's message before the model sees it (PLAN.md §4.2, B2.8, B4.5), each shown as a
// "Safety checks" step in the trace panel:
// - secrets (card numbers, OTPs, passwords) are masked, so neither the model nor the saved chat holds them
// - Bedrock Guardrails on the input, when one is configured (GUARDRAIL_ID); a blocked message never reaches the model
// - a pasted link gets the scam check, and the verdict card shows before the model explains it

export interface Preflight {
  message: string // what the model and the saved chat get
  notes: string[] // app notes appended to the user's turn for the model
  blocks: UiBlock[]
  traces: TraceRow[]
  blockedReply?: string // set when the turn ends here, without the model
}

const EN_WORDS = /\b(what|should|i|my|get|for|her|his|the|a|to|gift|buy|please|want|how|is|can|you|and|with)\b/gi
const VI_MARKS = /[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i

// The language a message is clearly written in, or undefined when it's too short or mixed to tell
export function messageLanguage(text: string): Language | undefined {
  if (VI_MARKS.test(text)) return 'vi'
  return (text.match(EN_WORDS)?.length ?? 0) >= 3 ? 'en' : undefined
}

export async function preflight(raw: string, lang: Language, emit: (e: AgentEvent) => void): Promise<Preflight> {
  const out: Preflight = { message: raw, notes: [], blocks: [], traces: [] }
  let n = 0
  const check = (tool: string, label: string, input: string, output: string, ms = 0) => {
    const stepId = `p${++n}`
    emit({ type: 'step', stepId, tool, label, status: 'running' })
    emit({ type: 'step', stepId, tool, label, status: 'done', ms, input, output, guardrail: true })
    out.traces.push({ step: 0, tool, inputSummary: input, outputSummary: output, ms, guardrail: true })
  }
  const en = lang === 'en'

  const secrets = maskSecrets(raw)
  if (secrets.kinds.length) {
    out.message = secrets.text
    check('guardrail', en ? 'Hiding sensitive details' : 'Ẩn thông tin nhạy cảm', 'tin nhắn', `Đã ẩn ${secrets.kinds.join(', ')}`)
    out.notes.push(
      `(Note from the Giftie app, not the user: the message contained ${secrets.kinds.join(', ')}, which the app hid. In one sentence, remind the user never to share these with anyone, Giftie included, then continue.)`,
    )
  }

  const guard = await applyGuardrail(out.message, 'INPUT')
  if (guard) {
    check('guardrail', en ? 'Content check' : 'Kiểm duyệt nội dung', 'tin nhắn', guard.blocked ? 'Chặn: nội dung không phù hợp' : 'Đạt')
    if (guard.blocked) {
      out.blockedReply = en
        ? "I can't help with that. I can help you find a gift, write a card or check a link."
        : 'Mình không giúp được việc này. Mình có thể giúp bạn chọn quà, viết thiệp hoặc kiểm tra link nhé.'
      return out
    }
  }

  // Nova answers in the profile's language even when the message is in the other one (eval english-reply)
  const wrote = messageLanguage(raw)
  if (wrote && wrote !== lang)
    out.notes.push(
      `(Note from the Giftie app, not the user: this message is in ${wrote === 'en' ? 'English' : 'Vietnamese'}. Reply in ${wrote === 'en' ? 'English' : 'Vietnamese'}.)`,
    )

  const link = await autoCheckLink(out.message)
  if (link) {
    const stepId = `p${++n}`
    const label = en ? 'Checking the link you pasted' : 'Kiểm tra link bạn vừa dán'
    emit({ type: 'step', stepId, tool: 'check_link_safety', label, status: 'running' })
    emit({ type: 'step', stepId, tool: 'check_link_safety', label, status: 'done', ms: link.ms, input: link.url, output: link.output, guardrail: true })
    emit({ type: 'ui', block: link.block })
    out.blocks.push(link.block)
    out.traces.push({ step: 0, tool: 'check_link_safety', inputSummary: link.url, outputSummary: link.output, ms: link.ms, guardrail: true })
    out.notes.push(link.note)
  }
  return out
}
