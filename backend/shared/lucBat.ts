import type { Generate } from './bedrock'
import { checkVerse, isBang, rhymeOf, rhymes, syllables } from './poem'
import RHYMES from './rhymes.json'

// Lục bát writer (B2.2, third attempt). Free-form Nova lục bát almost never passed the checker, and forcing rhyme
// words first (the reverted scaffolds) passed but read as word salad. Here meaning comes first and the code only
// fixes what it can point at:
//   1. plan: Nova writes the two ideas of the card in prose (one per couplet)
//   2. draft each 6/8 couplet several times in parallel, every syllable numbered ("1.Sáng 2.nay …"), so Nova
//      counts syllable by syllable; couplet 2 is told which word its line 6 must rhyme with
//   3. check each couplet on its own (counts, rhymes, thanh bằng, the link to the couplet before)
//   4. repair only the broken spot: "line 8 has 9 syllables", or "syllable 6 of line 8 must rhyme with thơm: pick
//      one of cơm, rơm…" with candidates from the rhyme dictionary (rhymes.json, real poets' rhyme words by
//      frequency, built by scripts/build-rhymes.mjs)
//   5. rank the complete poems for naturalness in one Nova call; only poems that pass the rules AND read
//      naturally get the "verse checked" badge
// Everything runs under a time budget; what doesn't finish in time is dropped. Steps go to the trace panel.

export interface Couplet {
  six: string[]
  eight: string[]
}

export interface LucBatOptions {
  drafts?: number // first-couplet drafts in parallel
  followDrafts?: number // second-couplet drafts per chosen first couplet
  budgetMs?: number
  now?: () => number
}

export interface LucBatPoem {
  text: string
  score?: number // naturalness 1–5 from the ranking call; undefined if ranking failed
  natural: boolean
}

export interface LucBatResult {
  poems: LucBatPoem[] // valid lục bát only, best first
  steps: string[] // plain-words trace, e.g. "Cặp 1: 6 bản → 3 đạt luật"
}

const DICT = RHYMES as Record<string, string[]>
const MIN_NATURAL = 4

// ---------- pure helpers ----------

const NUMBERED = /(\d+)\s*[.):]\s*(\p{L}+)/gu

function stripThinking(raw: string): string {
  return raw
    .replace(/<thinking>[\s\S]*?<\/thinking>/g, '')
    .replace(/<thinking>[\s\S]*$/, '')
    .replace(/\*\*|__|`/g, '')
}

// One numbered line ("6: 1.Sáng 2.nay 3.ấm …") → its syllables. Lines without numbers fall back to plain words,
// minus a leading "6:" / "Line 1:" / "Câu 2:" label.
function lineSyllables(line: string): string[] {
  const numbered = [...line.matchAll(NUMBERED)].map((m) => m[2])
  if (numbered.length >= 3) return numbered
  return syllables(line.replace(/^\s*(?:line|câu|dòng)?\s*\d+\s*[:.)-]\s*/i, '')).filter((w) => !/^\d+$/.test(w))
}

// Model answer → couplet: the first two non-empty lines that carry syllables
export function parseNumbered(raw: string): Couplet | undefined {
  const lines = stripThinking(raw)
    .normalize('NFC')
    .split('\n')
    .map(lineSyllables)
    .filter((l) => l.length >= 3)
  if (lines.length < 2) return undefined
  return { six: lines[0], eight: lines[1] }
}

const cap = (w: string) => w.charAt(0).toLocaleUpperCase('vi') + w.slice(1)
const lower = (w: string) => w.toLocaleLowerCase('vi')

export function lineText(syl: string[]): string {
  return syl.map((w, i) => (i === 0 ? cap(w) : w)).join(' ')
}

export const coupletText = (c: Couplet) => `${lineText(c.six)}\n${lineText(c.eight)}`

export function numbered(c: Couplet): string {
  const n = (syl: string[]) => syl.map((w, i) => `${i + 1}.${w}`).join(' ')
  return `6: ${n(c.six)}\n8: ${n(c.eight)}`
}

// Thanh bằng words that rhyme with `word`, most used first; exact rhymes, then near rhymes (vần thông)
export function rhymeCandidates(word: string, n = 18, exclude: string[] = []): string[] {
  const skip = new Set([word, ...exclude].map(lower))
  const exact = DICT[rhymeOf(word)] ?? []
  const near = exact.length >= n ? [] : Object.entries(DICT).flatMap(([, ws]) => (rhymes(ws[0], word) === 'near' ? ws : []))
  return [...new Set([...exact, ...near])].filter((w) => !skip.has(w) && isBang(w)).slice(0, n)
}

export interface CoupletCheck {
  ok: boolean
  errors: string[]
  // Which rhyme slot to repair and the word it must rhyme with (undefined = any thanh bằng word)
  slots: { line: 6 | 8; syllable: number; rhymeWith?: string }[]
}

// One 6/8 couplet. prevEnd = syllable 8 of the 8-line before it, which syllable 6 of this 6-line must rhyme with.
export function checkCouplet(c: Couplet, prevEnd?: string): CoupletCheck {
  const errors: string[] = []
  const slots: CoupletCheck['slots'] = []
  if (c.six.length !== 6) errors.push(`Line 6 has ${c.six.length} syllables; it needs exactly 6.`)
  if (c.eight.length !== 8) errors.push(`Line 8 has ${c.eight.length} syllables; it needs exactly 8.`)
  if (errors.length) return { ok: false, errors, slots }

  const [a, b, end] = [c.six[5], c.eight[5], c.eight[7]]
  const sixOk = isBang(a) && (!prevEnd || (!!rhymes(a, prevEnd) && lower(a) !== lower(prevEnd)))
  if (!sixOk) {
    errors.push(
      prevEnd
        ? `Syllable 6 of line 6 ("${a}") must be thanh bằng and rhyme with "${prevEnd}", the last syllable of the line before.`
        : `Syllable 6 of line 6 ("${a}") must be thanh bằng (no tone mark, or the grave accent).`,
    )
    slots.push({ line: 6, syllable: 6, rhymeWith: prevEnd ?? (isBang(b) ? b : undefined) })
  }
  if (!isBang(b) || !rhymes(a, b) || lower(a) === lower(b)) {
    errors.push(`Syllable 6 of line 8 ("${b}") must be thanh bằng and rhyme with "${a}" (a different word).`)
    if (sixOk) slots.push({ line: 8, syllable: 6, rhymeWith: a })
  }
  if (!isBang(end)) {
    errors.push(`Syllable 8 of line 8 ("${end}") must be thanh bằng (no tone mark, or the grave accent).`)
    slots.push({ line: 8, syllable: 8 })
  }
  return { ok: !errors.length, errors, slots }
}

// Fewer errors first; a wrong count is worse than a wrong rhyme (it needs a bigger rewrite)
export function coupletScore(c: Couplet, prevEnd?: string): number {
  const check = checkCouplet(c, prevEnd)
  const count = Math.abs(c.six.length - 6) + Math.abs(c.eight.length - 8)
  return count * 10 + check.errors.length
}

// Model answer with scores → per-poem score (1-based "i"); tolerant of code fences and extra text
export function parseScores(raw: string, count: number): (number | undefined)[] {
  const text = stripThinking(raw)
  const json = text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)
  const scores: (number | undefined)[] = Array.from({ length: count }, () => undefined)
  try {
    for (const r of JSON.parse(json) as { i?: unknown; score?: unknown }[]) {
      const i = Number(r.i) - 1
      const s = Number(r.score)
      if (i >= 0 && i < count && s >= 1 && s <= 5) scores[i] = s
    }
  } catch {
    // ranking is best effort
  }
  return scores
}

export function parseIdeas(raw: string): string[] | undefined {
  const text = stripThinking(raw)
  try {
    const ideas = (JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { ideas?: unknown }).ideas
    if (Array.isArray(ideas) && ideas.length >= 2) return ideas.slice(0, 2).map((s) => String(s).slice(0, 200))
  } catch {
    // fall through
  }
  return undefined
}

// ---------- prompts ----------

// Real verses (public domain) plus one card-style example, numbered the way we want answers
const EXAMPLES = [
  'Gió đưa cành trúc la đà\nTiếng chuông Trấn Vũ canh gà Thọ Xương',
  'Anh đi anh nhớ quê nhà\nNhớ canh rau muống nhớ cà dầm tương',
  'Trăm năm trong cõi người ta\nChữ tài chữ mệnh khéo là ghét nhau',
]
// Our own card example: two linked couplets (nhà → già)
export const CARD_EXAMPLE =
  'Sáng nay ấm chén trà thơm\nCon xa vẫn nhớ bữa cơm quê nhà\nMừng mẹ thêm tuổi chưa già\nMắt cười vẫn sáng như là ngày xưa'

const asCouplet = (text: string): Couplet => {
  const [six, eight] = text.split('\n').map(syllables)
  return { six, eight }
}

const RULES = `Lục bát rules for one couplet:
- line 6 has exactly 6 syllables, line 8 has exactly 8 (one syllable = one written Vietnamese word, e.g. "hạnh" and "phúc" are two)
- syllable 6 of line 8 rhymes with syllable 6 of line 6 (same vowel and ending, e.g. thơm/cơm, nhà/già, thương/đường), and they are different words
- those rhyme syllables and syllable 8 of line 8 are thanh bằng: no tone mark or the grave accent (thơm, nhà, già, đường), never sắc, hỏi, ngã, nặng (sáng, nhỏ, mãi, mẹ)
- usually syllables 2 and 6 are bằng and syllable 4 is trắc`

const FORMAT = `Number every syllable. Examples from real verse:
${EXAMPLES.map((e) => numbered(asCouplet(e))).join('\n\n')}

A greeting card in two linked couplets (line 8 of couplet 1 ends "nhà", so line 6 of couplet 2 rhymes on "già"):
${CARD_EXAMPLE.split('\n')
  .reduce<string[]>((acc, l, i, all) => (i % 2 ? [...acc, numbered({ six: syllables(all[i - 1]), eight: syllables(l) })] : acc), [])
  .join('\n')}`

const MEANING = `Meaning comes first: each line is natural, grammatical everyday Vietnamese that a real person would write on a card, and the couplet says the idea clearly. No filler or made-up compounds, no repeated words, no clichés strung together. Use the kinship terms from the system prompt.`

// Each parallel draft gets a different nudge, or they come back identical
const VARIANTS = [
  'Start from a concrete everyday image.',
  'Start by speaking directly to the recipient.',
  'Use a simple image from nature or the season.',
  'Keep the words very plain and warm.',
  'Start from the sender’s feeling.',
  'Use one small, specific detail from the idea.',
  'Start with the occasion itself.',
  'Make it sound spoken, like a message from family.',
  'Use a gentle, hopeful tone.',
]

function planPrompt(): string {
  return `You will write a short lục bát greeting card (2 couplets, 4 lines). First plan it: write the two ideas in plain Vietnamese prose, one short sentence each.
Idea 1: something concrete and personal about the recipient or your relationship (use a memory or interest if given).
Idea 2: the wish for the occasion, tied to idea 1.
Answer with JSON only: {"ideas": ["…", "…"]}`
}

function draftPrompt(idea: string, variant: string, prev?: Couplet): string {
  const prevEnd = prev?.eight[7]
  return [
    prev
      ? `Write couplet 2 (the last two lines) of a 4-line lục bát card. Couplet 1 is:\n${coupletText(prev)}\nIdea for couplet 2: ${idea}\nSyllable 6 of line 6 MUST rhyme with "${prevEnd}" (the last word of couplet 1) and be thanh bằng, a different word, e.g. one of: ${rhymeCandidates(prevEnd!, 18, [...prev.six, ...prev.eight]).join(', ')}. Choose the one that fits your sentence.`
      : `Write couplet 1 (the first two lines) of a 4-line lục bát card.\nIdea for this couplet: ${idea}`,
    variant,
    RULES,
    FORMAT,
    MEANING,
    'Answer with exactly two lines, "6: …" and "8: …", numbered like the examples. Nothing else.',
  ].join('\n\n')
}

function repairPrompt(c: Couplet, check: CoupletCheck, prev?: Couplet): string {
  const used = [...(prev ? [...prev.six, ...prev.eight] : []), ...c.six, ...c.eight]
  const hints = check.slots.map((s) => {
    const where = `syllable ${s.syllable} of line ${s.line}`
    if (!s.rhymeWith) return `- For ${where}, end on a thanh bằng word instead.`
    return `- For ${where}, use a word that rhymes with "${s.rhymeWith}" and fits the meaning, e.g. one of: ${rhymeCandidates(s.rhymeWith, 18, used).join(', ')}. Reword the end of that line around it so it stays natural.`
  })
  const keep = [
    check.errors.some((e) => e.includes('line 6') || e.startsWith('Line 6')) ? undefined : 'Keep line 6 exactly as it is.',
    check.errors.some((e) => e.includes('line 8') || e.startsWith('Line 8')) ? undefined : 'Keep line 8 exactly as it is.',
  ].filter(Boolean)
  return [
    prev ? `This is couplet 2 of a lục bát card. Couplet 1 is:\n${coupletText(prev)}` : 'This is couplet 1 of a lục bát card.',
    `It breaks the rules:\n${numbered(c)}\n\nProblems:\n${check.errors.map((e) => `- ${e}`).join('\n')}`,
    hints.length ? `How to fix:\n${hints.join('\n')}` : '',
    `Fix only what is listed, keep the idea. ${keep.join(' ')}`,
    RULES,
    MEANING,
    'Answer with exactly two numbered lines, "6: 1.… 2.…" and "8: 1.… 2.…". Nothing else.',
  ]
    .filter(Boolean)
    .join('\n\n')
}

function rankPrompt(poems: string[]): string {
  return `These are Vietnamese lục bát poems for the greeting card described in the system prompt. They already follow the meter; judge only how they read to a native speaker:
- every line is a natural, grammatical phrase and the poem makes sense as a whole
- it fits the recipient and the occasion, with the right kinship terms
- no filler, forced or made-up words, no repeated words
Score 1–5: 5 = a native speaker would happily write it on a card; 4 = good, small awkwardness; 3 = understandable but clearly forced; 1–2 = nonsense or wrong.

${poems.map((p, i) => `${i + 1}.\n${p}`).join('\n\n')}

Answer with JSON only: [{"i": 1, "score": 4, "why": "short reason"}, …] with one entry per poem.`
}

// ---------- pipeline ----------

// Results that settled before the deadline; the rest are ignored (Bedrock calls can't be cancelled here).
// Failed calls go to `errors`.
async function settleBy<T>(tasks: Promise<T>[], deadline: number, now: () => number, errors: unknown[] = []): Promise<T[]> {
  const done: T[] = []
  const all = Promise.allSettled(
    tasks.map((t) =>
      t.then(
        (v) => void done.push(v),
        (err) => void errors.push(err),
      ),
    ),
  )
  const left = deadline - now()
  if (left <= 0) return done
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([all, new Promise((r) => (timer = setTimeout(r, left)))])
  clearTimeout(timer)
  return [...done]
}

const key = (c: Couplet) => [...c.six, '|', ...c.eight].map(lower).join(' ')

function uniq(cs: Couplet[]): Couplet[] {
  const seen = new Set<string>()
  return cs.filter((c) => !seen.has(key(c)) && seen.add(key(c)))
}

export async function writeLucBat(system: string, generate: Generate, opts: LucBatOptions = {}): Promise<LucBatResult> {
  const { drafts = 6, followDrafts = 3, budgetMs = 9000, now = Date.now } = opts
  const start = now()
  const deadline = start + budgetMs
  const left = () => deadline - now()
  const steps: string[] = []
  const errors: unknown[] = []
  const gen = (prompt: string, temperature: number, maxTokens = 300) =>
    generate({ system, prompt, temperature, maxTokens })

  // 1. plan
  const [planRaw] = await settleBy([gen(planPrompt(), 0.7, 250)], start + Math.min(3000, budgetMs / 3), now, errors)
  const planned = planRaw ? parseIdeas(planRaw) : undefined
  const ideas = planned ?? [
    'Một kỷ niệm hoặc hình ảnh gần gũi về người nhận.',
    'Lời chúc cho dịp này, gắn với hình ảnh đó.',
  ]
  steps.push(planned ? `Lập ý: ${ideas.join(' / ')}` : 'Lập ý: dùng ý mặc định')

  type Attempt = { c: Couplet; prev?: Couplet }
  const attempt = (prev?: Couplet) => (raw: string) => {
    const c = parseNumbered(raw)
    return c ? { c, prev } : undefined
  }
  const check = (a: Attempt) => checkCouplet(a.c, a.prev?.eight[7])
  const found = (xs: (Attempt | undefined)[]) => xs.filter((a): a is Attempt => !!a)

  // 2–4. draft, check and repair one couplet position
  async function couplets(prompts: { prompt: string; prev?: Couplet }[], label: string, reserveMs: number) {
    const parsed = found(
      await settleBy(
        prompts.map(({ prompt, prev }) => gen(prompt, 0.9).then(attempt(prev))),
        deadline - reserveMs,
        now,
        errors,
      ),
    )
    let passing = parsed.filter((a) => check(a).ok)
    let note = `${label}: ${prompts.length} bản → ${passing.length} đạt luật`

    // Repair the closest failures (one round), only if there's time left for what comes after
    const failing = parsed
      .filter((a) => !check(a).ok)
      .sort((x, y) => coupletScore(x.c, x.prev?.eight[7]) - coupletScore(y.c, y.prev?.eight[7]))
      .slice(0, 3)
    if (passing.length < 3 && failing.length && left() > reserveMs + 1500) {
      const fixed = found(
        await settleBy(
          failing.map((a) => gen(repairPrompt(a.c, check(a), a.prev), 0.5).then(attempt(a.prev))),
          deadline - reserveMs,
          now,
          errors,
        ),
      )
      const good = fixed.filter((a) => check(a).ok)
      note += ` · sửa ${failing.length} bản → +${good.length}`
      passing = [...passing, ...good]
    }
    if (errors.length) note += ` · ${errors.length} lần gọi lỗi`
    steps.push(note)
    return passing
  }

  // Couplet 1: n drafts of idea 1, keep up to 3 different passing ones
  const firsts = uniq(
    (
      await couplets(
        Array.from({ length: drafts }, (_, i) => ({ prompt: draftPrompt(ideas[0], VARIANTS[i % VARIANTS.length]) })),
        'Cặp 1',
        3500,
      )
    ).map((r) => r.c),
  ).slice(0, 3)
  // Every call failed (throttled, no access…): let the caller report a retryable model error
  if (!firsts.length && errors.length >= drafts + (planned ? 0 : 1)) throw errors[0]
  if (!firsts.length) return { poems: [], steps }

  // Couplet 2: a few drafts of idea 2 after each first couplet
  const seconds = await couplets(
    firsts.flatMap((prev, p) =>
      Array.from({ length: followDrafts }, (_, i) => ({
        prev,
        prompt: draftPrompt(ideas[1], VARIANTS[(p * followDrafts + i + 3) % VARIANTS.length], prev),
      })),
    ),
    'Cặp 2',
    1200,
  )

  // Whole poems, at most 2 per first couplet, re-checked as a whole by the same checker the badge uses
  const perFirst = new Map<string, number>()
  const seen = new Set<string>()
  const texts: string[] = []
  for (const { c, prev } of seconds) {
    const k = key(prev!)
    const text = `${coupletText(prev!)}\n${coupletText(c)}`
    if ((perFirst.get(k) ?? 0) >= 2 || seen.has(text) || !checkVerse(text, 'luc_bat').ok) continue
    perFirst.set(k, (perFirst.get(k) ?? 0) + 1)
    seen.add(text)
    texts.push(text)
  }
  if (!texts.length) return { poems: [], steps }

  // 5. rank for naturalness
  const [rankRaw] = await settleBy([gen(rankPrompt(texts), 0, 400)], Math.max(deadline, now() + 1500), now, errors)
  const scores = rankRaw ? parseScores(rankRaw, texts.length) : texts.map(() => undefined)
  const poems = texts
    .map((text, i) => ({ text, score: scores[i], natural: (scores[i] ?? 0) >= MIN_NATURAL }))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
  steps.push(
    scores.some((s) => s !== undefined)
      ? `Chấm độ tự nhiên: ${poems.map((p) => p.score ?? '?').join(' · ')} (đạt từ ${MIN_NATURAL})`
      : 'Chấm độ tự nhiên: không chấm được',
  )
  steps.push(`Tổng thời gian ${((now() - start) / 1000).toFixed(1)} s`)
  return { poems, steps }
}
