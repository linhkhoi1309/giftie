import type { CardOption, CardStyle, ComposeCardRequest, OccasionType, Recipient } from '../../src/shared/contracts'
import type { Generate } from './bedrock'
import { writeLucBat } from './lucBat'
import { checkVerse, syllables, verseScore, type VerseCheck } from './poem'
import { pairCount } from './ngram'
import { audienceOf, fillStanza, isFirstYear, kinFor, selfFor, stanzasFor } from './verseBank'

// The card writer (PLAN.md B2.2): POST /cards/compose (Card studio) and the agent's compose_card tool.
// Vietnamese lục bát written from scratch goes through the couplet pipeline in lucBat.ts; the rest below.
// Verse: no Nova model writes valid lục bát in one shot (B0.2), so it drafts CANDIDATES in parallel, checks each
// with the verse checker (B2.1), sends the failures back with the checker's errors (up to RETRY_ROUNDS), and
// returns the best 3. Only drafts that pass get verseChecked, which is what the "verse checked" badge shows.

export const VERSE_STYLES: CardStyle[] = ['luc_bat', 'verse_4', 'verse_5']
const CANDIDATES = 5
const RETRY_ROUNDS = 2

export interface WriterContext {
  senderName: string
  recipient?: Pick<Recipient, 'name' | 'relationship' | 'kinshipTerm'>
  occasionType?: OccasionType
  toneSamples?: string[]
}

const OCCASION: Record<OccasionType, string> = {
  birthday: 'sinh nhật (birthday)',
  anniversary: 'kỷ niệm ngày yêu / ngày cưới (anniversary)',
  women_day: 'ngày Phụ nữ 20/10 or 8/3',
  teacher_day: 'ngày Nhà giáo 20/11',
  tet: 'Tết Nguyên Đán (Lunar New Year)',
  wedding: 'đám cưới (wedding)',
  farewell: 'chia tay đồng nghiệp (farewell)',
  thank_you: 'lời cảm ơn (thank you)',
  other: 'a general greeting',
}

const STYLE: Record<CardStyle, string> = {
  wishes: 'warm, sincere wishes in natural everyday language',
  formal: 'polite and respectful (kính chúc…), suitable for a boss, client or elder',
  funny: 'light and playful, a gentle joke, still kind',
  romantic: 'tender and affectionate, for a partner',
  cau_doi: 'a câu đối: exactly two parallel lines with the same number of syllables (7 each), mirrored structure',
  luc_bat: `a lục bát poem of exactly 4 lines: 6, 8, 6, 8 syllables (one syllable = one written word).
Rhymes, counting syllables in each line:
- line 1 syllable 6 rhymes with line 2 syllable 6
- line 2 syllable 8 rhymes with line 3 syllable 6
- line 3 syllable 6 rhymes with line 4 syllable 6
- every rhyming syllable and the last syllable of lines 2 and 4 must be thanh bằng: no tone mark, or the grave accent (à, ề…), never sắc/hỏi/ngã/nặng
Example (6/8/6/8, rhymes trang–ràng, thương–khương–đường):
Hôm nay tuổi mới sang trang
Gửi mẹ lời chúc rộn ràng yêu thương
Mong mẹ vui khoẻ an khương
Ngày ngày hạnh phúc, con đường thênh thang`,
  verse_4: 'a thơ 4 chữ poem: exactly 4 lines of exactly 4 syllables (words) each, lines 2 and 4 rhyming',
  verse_5: 'a thơ 5 chữ poem: exactly 4 lines of exactly 5 syllables (words) each, lines 2 and 4 rhyming',
}

// How the sender usually refers to themselves (xưng hô) for a relationship; the model adapts if unsure
const SELF: Record<string, string> = {
  mother: 'con',
  father: 'con',
  'mother-in-law': 'con',
  mentor: 'em',
  boss: 'em',
  teacher: 'em (or the parent writing for their child)',
  friend: 'mình or tui',
  colleague: 'em or mình',
}

function systemPrompt(req: ComposeCardRequest, ctx: WriterContext, styleLine = `Style: ${STYLE[req.style]}.`): string {
  const r = ctx.recipient
  const lang =
    req.language === 'en'
      ? 'Write in English.'
      : req.language === 'both'
        ? 'Write in Vietnamese, then a blank line, then a short English version.'
        : 'Write in Vietnamese with correct diacritics.'
  return [
    'You write greeting-card messages for a Vietnamese gifting app. Output only the message itself: no title, no quotes, no labels, no explanations, no markdown.',
    `Sender: ${ctx.senderName}.`,
    r
      ? `Recipient: ${r.name}, the sender's ${r.relationship}. Address them as "${r.kinshipTerm}"${SELF[r.relationship] ? `; the sender calls themselves "${SELF[r.relationship]}"` : ''}.`
      : 'Recipient: unknown; address them as "bạn".',
    `Occasion: ${OCCASION[req.occasionType ?? ctx.occasionType ?? 'other']}.`,
    styleLine,
    VERSE_STYLES.includes(req.style) || req.style === 'cau_doi'
      ? ''
      : req.length === 'short'
        ? 'Length: one sentence, at most 25 words.'
        : 'Length: 2–3 sentences, at most 60 words.',
    lang,
    ctx.toneSamples?.length && req.style !== 'formal'
      ? `Match the sender's own voice, e.g.: ${ctx.toneSamples.map((s) => `"${s}"`).join(' ')}`
      : '',
    req.memories?.length ? `Weave in this memory naturally: ${req.memories.join('; ')}.` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

// Different angles so parallel drafts don't come back identical
const ANGLES = [
  'Focus on wishes for their health and happiness.',
  'Mention something personal about them or your relationship.',
  'Make it short and heartfelt, with a fresh image.',
  'Use a warm, playful tone.',
  'Use a seasonal or nature image.',
]

function taskPrompt(req: ComposeCardRequest, angle: string): string {
  const draft = req.draft?.trim()
  if (req.refine === 'fix_spelling')
    return `Fix only spelling, Vietnamese diacritics, spacing and punctuation in this message. Keep every word choice otherwise:\n${draft}`
  if (req.refine === 'shorter') return `Rewrite this message shorter, keeping its feeling:\n${draft}`
  if (req.refine === 'funnier') return `Rewrite this message to be funnier but still kind:\n${draft}`
  if (req.refine === 'add_name') return `Rewrite this message so it addresses the recipient by name:\n${draft}`
  if (req.mode === 'polish' && draft)
    return `Polish this draft from the sender. Keep their meaning and voice; improve the wording. ${angle}\nDraft:\n${draft}`
  return `Write the card. ${angle}`
}

// Model output → card text: drop thinking, markdown, labels and wrapping quotes
export function cleanCardText(raw: string): string {
  return raw
    .replace(/<thinking>[\s\S]*?<\/thinking>/g, '')
    .replace(/<thinking>[\s\S]*$/, '')
    .replace(/\*\*|__|^#+\s*/gm, '')
    .split('\n')
    .map((l) => l.trim().replace(/^(?:lựa chọn|option|bài|phương án)\s*\d*\s*[:.)-]\s*/i, ''))
    .join('\n')
    .trim()
    .replace(/^["“'«]+|["”'»]+$/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// The verse part of a "both" card is the Vietnamese text before the blank line
const versePart = (text: string, req: ComposeCardRequest) => (req.language === 'both' ? text.split(/\n\s*\n/)[0] : text)

interface Draft {
  text: string
  check: VerseCheck
}

async function writeVerse(req: ComposeCardRequest, system: string, generate: Generate): Promise<CardOption[]> {
  const check = (text: string) => checkVerse(versePart(text, req), req.style)
  const first = await Promise.allSettled(
    ANGLES.slice(0, CANDIDATES).map((a) => generate({ system, prompt: taskPrompt(req, a), temperature: 0.9 })),
  )
  let drafts: Draft[] = first
    .flatMap((r) => (r.status === 'fulfilled' ? [cleanCardText(r.value)] : []))
    .filter(Boolean)
    .map((text) => ({ text, check: check(text) }))

  for (let round = 0; round < RETRY_ROUNDS && drafts.filter((d) => d.check.ok).length < 3; round++) {
    const failing = drafts
      .filter((d) => !d.check.ok)
      .sort((a, b) => verseScore(a.check) - verseScore(b.check))
      .slice(0, 3)
    if (!failing.length) break
    const fixed = await Promise.allSettled(
      failing.map((d) =>
        generate({
          system,
          prompt: `This draft breaks the verse rules:\n${d.text}\n\nProblems:\n- ${d.check.errors.join('\n- ')}\n\nWrite a corrected version that follows every rule. Count the syllables of each line before answering. Output only the poem.`,
          temperature: 0.7,
        }),
      ),
    )
    const replacements = fixed
      .flatMap((r) => (r.status === 'fulfilled' ? [cleanCardText(r.value)] : []))
      .filter(Boolean)
    drafts = [...drafts, ...replacements.map((text) => ({ text, check: check(text) }))]
  }

  const seen = new Set<string>()
  return drafts
    .sort((a, b) => verseScore(a.check) - verseScore(b.check))
    .filter((d) => !seen.has(d.text) && seen.add(d.text))
    .slice(0, 3)
    .map((d) => ({ message: d.text, style: req.style, verseChecked: d.check.ok || undefined }))
}

// Lục bát from the couplet pipeline: only poems that pass the rules, the word-pair check and the judge get the
// badge; valid but awkward or unjudged ones fill the list without it; nothing valid → undefined, and the
// free-form writer runs.
// Lục bát from the stanza bank (verseBank.ts), like Zalo's Thiệp AI: every stanza is checked valid and natural
// for every kinship fill, so the verse is always right. Nova does what it is good at: from up to 8 stanzas that
// fit the occasion and the person, it picks 3 and writes one personal prose line under each (a memory, the
// gift). If Nova fails, the first 3 stanzas go out without the line. Regenerating reshuffles the candidates,
// which is the studio's "another poem".
const BANK_CANDIDATES = 8

function shuffled<T>(xs: T[], rng: () => number): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// A word written twice in a row by mistake ("tay nắm nắm chặt", live test 28/11). Vietnamese reduplication is
// normal ("mãi mãi", "xinh xinh"), so a repeat only counts when the corpus hardly ever has it.
export function accidentalRepeat(line: string): boolean {
  const words = syllables(line).map((w) => w.toLocaleLowerCase('vi'))
  return words.some((w, i) => i > 0 && w === words[i - 1] && (pairCount(w, w) ?? 99) < 5)
}

export function parsePicks(raw: string, count: number): { i: number; line?: string }[] {
  const text = cleanCardText(raw)
  const json = text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)
  const out: { i: number; line?: string }[] = []
  try {
    for (const r of JSON.parse(json) as { i?: unknown; line?: unknown }[]) {
      const i = Number(r.i) - 1
      if (!(i >= 0 && i < count) || out.some((o) => o.i === i)) continue
      const line =
        typeof r.line === 'string'
          ? cleanCardText(r.line).replace(/\s*\n\s*/g, ' ').slice(0, 200).trim()
          : undefined
      out.push({ i, line: line && !accidentalRepeat(line) ? line : undefined })
    }
  } catch {
    // picking is best effort
  }
  return out.slice(0, 3)
}

async function bankOptions(
  req: ComposeCardRequest,
  ctx: WriterContext,
  generate: Generate,
  trace?: string[],
  rng: () => number = Math.random,
): Promise<CardOption[]> {
  const r = ctx.recipient
  const audience = audienceOf(r?.relationship, r?.kinshipTerm)
  const k = kinFor(audience, r?.kinshipTerm)
  const s = selfFor(audience, r?.relationship, k)
  const occasion = req.occasionType ?? ctx.occasionType ?? 'other'
  const firstYear = isFirstYear([...(req.memories ?? []), req.draft])
  const fitting = stanzasFor(occasion, audience, firstYear)
  // Stanzas written for this occasion first (shuffled for variety), general ones after
  const own = fitting.filter((st) => st.occasions.includes(occasion))
  const rest = fitting.filter((st) => !st.occasions.includes(occasion))
  const candidates = [...shuffled(own, rng), ...shuffled(rest, rng)]
    .slice(0, BANK_CANDIDATES)
    .map((st) => fillStanza(st.text, k, s))
    .filter((text) => checkVerse(text, 'luc_bat').ok) // always true for the tested bank; never ship a broken fill
  if (!candidates.length) return []
  trace?.push(`Kho thơ: ${fitting.length} bài hợp dịp này (${k}/${s}), đưa ${candidates.length} bài cho Nova chọn`)

  const prompt = `These lục bát stanzas are already checked; never change them. Pick the ${Math.min(3, candidates.length)} that fit this card best (the person, the relationship, the occasion), best first. Never pick a stanza that contradicts the card's details (e.g. "bao năm" for a first anniversary). For each, write ONE short line of plain Vietnamese prose to go under the poem: personal and warm, naming the recipient or using one concrete detail from the memories or the gift, the right kinship terms, at most 20 words, no rhyme needed, not repeating the poem. Check the line once for typos and repeated words.

${candidates.map((c, i) => `${i + 1}.\n${c}`).join('\n\n')}

Answer with JSON only: [{"i": 2, "line": "…"}, …]`
  let picks: { i: number; line?: string }[] = []
  try {
    picks = parsePicks(await generate({ system: systemPrompt(req, ctx), prompt, temperature: 0.6, maxTokens: 400 }), candidates.length)
  } catch (err) {
    trace?.push(`Nova không chọn được (${(err as Error).name}), dùng 3 bài đầu`)
  }
  if (picks.length < Math.min(3, candidates.length))
    for (let i = 0; i < candidates.length && picks.length < 3; i++) if (!picks.some((p) => p.i === i)) picks.push({ i })
  trace?.push(`Nova chọn bài ${picks.map((p) => p.i + 1).join(', ')}${picks.some((p) => p.line) ? ' và viết lời riêng' : ''}`)
  return picks.map(({ i, line }) => ({
    message: line ? `${candidates[i]}\n\n${line}` : candidates[i],
    style: 'luc_bat' as const,
    verseChecked: true,
  }))
}

async function lucBatOptions(
  req: ComposeCardRequest,
  ctx: WriterContext,
  generate: Generate,
  trace?: string[],
): Promise<CardOption[] | undefined> {
  const system = systemPrompt(
    req,
    ctx,
    'Style: a lục bát poem (6/8 couplets). The task message says exactly which part to write and in what format.',
  )
  // Names may sit next to any word, so the word-pair check skips them
  const keep = [ctx.recipient?.name, ctx.recipient?.kinshipTerm, ctx.senderName, ...(req.memories ?? [])]
    .filter((x): x is string => !!x)
    .flatMap((t) => t.split(/\s+/).filter((w, i) => i === 0 || /^\p{Lu}/u.test(w)))
  const { poems, steps } = await writeLucBat(system, generate, { keep })
  trace?.push(...steps)
  // Natural first; then valid but unjudged or awkward (3) ones without the badge; nonsense (1–2) never shows
  const shown = [
    ...poems.filter((p) => p.natural),
    ...poems.filter((p) => !p.natural && (p.score === undefined || p.score >= 3)),
  ].slice(0, 3)
  if (!shown.length) return undefined
  return shown.map((p) => ({ message: p.text, style: 'luc_bat' as const, verseChecked: p.natural || undefined }))
}

// `trace` collects plain-words steps (lục bát pipeline) for the agent's trace panel
export async function composeCard(
  req: ComposeCardRequest,
  ctx: WriterContext,
  generate: Generate,
  trace?: string[],
): Promise<CardOption[]> {
  if (req.style === 'luc_bat' && req.language === 'vi' && !req.refine && req.mode !== 'polish') {
    // Default: the checked stanza bank. LUCBAT_MODE=generate runs the experimental couplet writer instead.
    const generated =
      typeof process !== 'undefined' && process.env.LUCBAT_MODE === 'generate'
        ? await lucBatOptions(req, ctx, generate, trace)
        : undefined
    if (generated) return generated
    const banked = await bankOptions(req, ctx, generate, trace)
    if (banked.length) return banked
    trace?.push('Không có bài hợp dịp, viết lại kiểu tự do')
  }
  const system = systemPrompt(req, ctx)
  if (VERSE_STYLES.includes(req.style) && req.refine !== 'fix_spelling') {
    const options = await writeVerse(req, system, generate)
    if (!options.length) throw new Error('card writer: every draft failed')
    return options
  }

  const count = req.refine === 'fix_spelling' ? 1 : 3
  const results = await Promise.allSettled(
    ANGLES.slice(0, count).map((a) =>
      generate({ system, prompt: taskPrompt(req, a), temperature: req.refine === 'fix_spelling' ? 0 : 0.85 }),
    ),
  )
  const texts = [
    ...new Set(results.flatMap((r) => (r.status === 'fulfilled' ? [cleanCardText(r.value)] : [])).filter(Boolean)),
  ]
  if (!texts.length) throw new Error('card writer: every draft failed')
  return texts.map((message) => ({ message, style: req.refine === 'funnier' ? 'funny' : req.style }))
}
