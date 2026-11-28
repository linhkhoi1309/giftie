import type { Generate, Reasoning } from './bedrock'
import { fluency, pairCount, toneKey, unseenPairs } from './ngram'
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
  writerReasoning?: Reasoning // Nova 2 extended thinking for drafts and repairs
  judgeReasoning?: Reasoning // and for the naturalness check
  keep?: string[] // names and other words that may sit next to anything (skipped by the word-pair check)
  now?: () => number
}

// Defaults, overridable from the environment for live experiments (infra/try-lucbat.sh)
const env = (k: string) => (typeof process === 'undefined' ? undefined : process.env[k])
const reasoningEnv = (k: string, dflt?: Reasoning) => {
  const v = env(k)
  return v === 'off' ? undefined : ((v as Reasoning | undefined) ?? dflt)
}
export const LUCBAT_DEFAULTS = {
  drafts: Number(env('LUCBAT_DRAFTS') ?? 10),
  followDrafts: Number(env('LUCBAT_FOLLOW') ?? 3),
  budgetMs: Number(env('LUCBAT_BUDGET_MS') ?? 9000),
  writerReasoning: reasoningEnv('LUCBAT_WRITER_REASONING'),
  judgeReasoning: reasoningEnv('LUCBAT_JUDGE_REASONING', 'low'),
}

export interface LucBatPoem {
  text: string
  score?: number // naturalness 1–5 from the ranking call; undefined if ranking failed
  badLines?: number[] // 1-based lines the judge flagged as unnatural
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

// Thanh bằng words that rhyme with `word`, most used first; exact rhymes, then near rhymes (vần thông). With the
// neighbouring words of the slot, words that really follow `before` / precede `after` in the corpus come first.
export function rhymeCandidates(
  word: string,
  n = 18,
  exclude: string[] = [],
  context: { before?: string; after?: string } = {},
): string[] {
  const skip = new Set([word, ...exclude].map(lower))
  const exact = DICT[rhymeOf(word)] ?? []
  const near = exact.length >= n ? [] : Object.entries(DICT).flatMap(([, ws]) => (rhymes(ws[0], word) === 'near' ? ws : []))
  const all = [...new Set([...exact, ...near])].filter((w) => !skip.has(w) && isBang(w))
  const { before, after } = context
  if (!before && !after) return all.slice(0, n)
  const fit = (w: string) =>
    Math.log1p((before ? pairCount(before, w) : 0) ?? 0) + Math.log1p((after ? pairCount(w, after) : 0) ?? 0)
  return all
    .map((w, i) => ({ w, f: fit(w), i }))
    .sort((a, b) => b.f - a.f || a.i - b.i)
    .slice(0, n)
    .map((x) => x.w)
}

export interface CoupletCheck {
  ok: boolean
  errors: string[]
  // Which rhyme slot to repair and the word it must rhyme with (undefined = any thanh bằng word)
  slots: { line: 6 | 8; syllable: number; rhymeWith?: string }[]
  unseen: string[] // word pairs never seen in the corpus ("hồ bồ")
}

// One 6/8 couplet. prevEnd = syllable 8 of the 8-line before it, which syllable 6 of this 6-line must rhyme with.
// Besides the meter, every adjacent word pair must occur in the corpus (ngram.ts), except next to `keep` words.
export function checkCouplet(c: Couplet, prevEnd?: string, keep: Set<string> = new Set()): CoupletCheck {
  const errors: string[] = []
  const slots: CoupletCheck['slots'] = []
  if (c.six.length !== 6) errors.push(`Line 6 has ${c.six.length} syllables; it needs exactly 6.`)
  if (c.eight.length !== 8) errors.push(`Line 8 has ${c.eight.length} syllables; it needs exactly 8.`)
  const unseen6 = unseenPairs(c.six, keep)
  const unseen8 = unseenPairs(c.eight, keep)
  const unnatural = (n: 6 | 8, pairs: string[]) =>
    pairs.length
      ? [
          `Line ${n}: ${pairs.map((p) => `"${p}"`).join(', ')} ${pairs.length > 1 ? 'are' : 'is'} not natural Vietnamese (never used in 200,000 poems).`,
        ]
      : []
  errors.push(...unnatural(6, unseen6), ...unnatural(8, unseen8))
  const unseen = [...unseen6, ...unseen8]
  if (c.six.length !== 6 || c.eight.length !== 8) return { ok: false, errors, slots, unseen }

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
  return { ok: !errors.length, errors, slots, unseen }
}

// Fewer errors first; a wrong count is worse than a wrong rhyme (it needs a bigger rewrite)
export function coupletScore(c: Couplet, prevEnd?: string, keep?: Set<string>): number {
  const check = checkCouplet(c, prevEnd, keep)
  const count = Math.abs(c.six.length - 6) + Math.abs(c.eight.length - 8)
  return count * 10 + check.errors.length
}

export interface Verdict {
  score?: number
  bad: number[]
}

// Judge answer → per-poem verdict (1-based "i"); tolerant of code fences and extra text
export function parseVerdicts(raw: string, count: number): (Verdict | undefined)[] {
  const text = stripThinking(raw)
  const json = text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)
  const out: (Verdict | undefined)[] = Array.from({ length: count }, () => undefined)
  try {
    for (const r of JSON.parse(json) as { i?: unknown; score?: unknown; bad?: unknown }[]) {
      const i = Number(r.i) - 1
      if (!(i >= 0 && i < count)) continue
      const s = Number(r.score)
      const bad = Array.isArray(r.bad) ? r.bad.map(Number).filter((n) => n >= 1 && n <= 8) : []
      out[i] = { score: s >= 1 && s <= 5 ? s : undefined, bad }
    }
  } catch {
    // judging is best effort
  }
  return out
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

// Real verses (public domain), numbered the way we want answers. Our own card text is deliberately not shown:
// Nova copied it word for word (live test 28/11).
const EXAMPLES = [
  'Gió đưa cành trúc la đà\nTiếng chuông Trấn Vũ canh gà Thọ Xương',
  'Anh đi anh nhớ quê nhà\nNhớ canh rau muống nhớ cà dầm tương',
  'Trăm năm trong cõi người ta\nChữ tài chữ mệnh khéo là ghét nhau',
]
// Linked couplets: Truyện Kiều (nhau → dâu)
const LINKED =
  'Trăm năm trong cõi người ta\nChữ tài chữ mệnh khéo là ghét nhau\nTrải qua một cuộc bể dâu\nNhững điều trông thấy mà đau đớn lòng'
// Used by tests as a known-good card
export const CARD_EXAMPLE =
  'Sáng nay ấm chén trà thơm\nCon xa vẫn nhớ bữa cơm quê nhà\nMừng mẹ thêm tuổi chưa già\nMắt cười vẫn sáng như là ngày xưa'

// Card couplets in the register we want (written for Giftie; each passes the checker and the word-pair check).
// Without one, drafts drifted from the format (live test 28/11: meter pass rate fell from ~1/3 to ~1/20); with a
// single fixed one, Nova copied it. So each draft sees two of these, rotating, and copies are rejected in code.
export const CARD_COUPLETS = [
  'Sáng nay ấm chén trà thơm\nCon xa vẫn nhớ bữa cơm quê nhà',
  'Chúc anh tuổi mới an khang\nĐường xa vạn dặm vững vàng bước chân',
  'Mùa xuân em gửi lời chào\nChúc cô năm mới dồi dào niềm vui',
  'Bao năm mình đã bên nhau\nVẫn thương như thuở ban đầu gặp em',
  'Chị đi đường mới thênh thang\nEm mong chị bước vững vàng đường xa',
  'Ba ngồi bên ấm trà xanh\nChúc ba vui khoẻ an lành bên con',
]
const exampleLines = new Set(
  [...CARD_COUPLETS, ...EXAMPLES, CARD_EXAMPLE].flatMap((c) => c.split('\n')).map((l) => syllables(l).map(toneKey).join(' ')),
)
// A draft line that repeats an example line word for word
export const copiesExample = (c: Couplet) =>
  [c.six, c.eight].some((l) => exampleLines.has(l.map(toneKey).join(' ')))

const asCouplet = (text: string): Couplet => {
  const [six, eight] = text.split('\n').map(syllables)
  return { six, eight }
}

const RULES = `Lục bát rules for one couplet:
- line 6 has exactly 6 syllables, line 8 has exactly 8 (one syllable = one written Vietnamese word, e.g. "hạnh" and "phúc" are two)
- syllable 6 of line 8 rhymes with syllable 6 of line 6 (same vowel and ending, e.g. thơm/cơm, nhà/già, thương/đường), and they are different words
- those rhyme syllables and syllable 8 of line 8 are thanh bằng: no tone mark or the grave accent (thơm, nhà, già, đường), never sắc, hỏi, ngã, nặng (sáng, nhỏ, mãi, mẹ)
- usually syllables 2 and 6 are bằng and syllable 4 is trắc`

const FORMAT = `Number every syllable. Examples from real verse (for the form only: never copy their words or lines):
${EXAMPLES.map((e) => numbered(asCouplet(e))).join('\n\n')}

How couplets link (line 8 of couplet 1 ends "nhau", so syllable 6 of the next line 6 rhymes: "dâu"):
${LINKED.split('\n')
  .reduce<string[]>((acc, l, i, all) => (i % 2 ? [...acc, numbered({ six: syllables(all[i - 1]), eight: syllables(l) })] : acc), [])
  .join('\n')}`

const MEANING = `Meaning comes first: each line is natural, grammatical everyday Vietnamese that a real person would write on a card, and the couplet says the idea clearly. Never put a word somewhere just because it rhymes: if a rhyme word doesn't fit, rephrase the whole line so a word that fits lands on that syllable. No made-up compounds, no filler words (nha, ta, à…) used only to fill a syllable, no repeated words. Use the kinship terms from the system prompt (never "chúng tôi" between family or partners).`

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
Idea 1: one simple, personal image of the recipient or your relationship. If a memory or interest is given, use at most ONE detail from it, in everyday words (not every noun: "mẹ thích trà", not "trà sen Tây Hồ, lan hồ điệp, ban công").
Idea 2: the wish for the occasion, tied to idea 1.
Simple and warm beats clever: plain words are much easier to fit into verse.
Answer with JSON only: {"ideas": ["…", "…"]}`
}

function draftPrompt(idea: string, variant: string, prev?: Couplet, k = 0): string {
  const prevEnd = prev?.eight[7]
  const cards = [CARD_COUPLETS[k % CARD_COUPLETS.length], CARD_COUPLETS[(k + 3) % CARD_COUPLETS.length]]
  return [
    prev
      ? `Write couplet 2 (the last two lines) of a 4-line lục bát card. Couplet 1 is:\n${coupletText(prev)}\nIdea for couplet 2: ${idea}\nSyllable 6 of line 6 MUST rhyme with "${prevEnd}" (the last word of couplet 1) and be thanh bằng, a different word, e.g. one of: ${rhymeCandidates(prevEnd!, 18, [...prev.six, ...prev.eight]).join(', ')}. Choose the one that fits your sentence.`
      : `Write couplet 1 (the first two lines) of a 4-line lục bát card.\nIdea for this couplet: ${idea}`,
    variant,
    RULES,
    FORMAT,
    `Greeting-card couplets in the register we want (to show the tone only: write your own lines, never reuse these):\n${cards.map((c) => numbered(asCouplet(c))).join('\n\n')}`,
    MEANING,
    'Answer with exactly two lines, "6: …" and "8: …", numbered like the examples. Nothing else.',
  ].join('\n\n')
}

function repairPrompt(c: Couplet, check: CoupletCheck, prev?: Couplet): string {
  const used = [...(prev ? [...prev.six, ...prev.eight] : []), ...c.six, ...c.eight]
  const hints = check.slots.map((s) => {
    const where = `syllable ${s.syllable} of line ${s.line}`
    if (!s.rhymeWith) return `- For ${where}, end on a thanh bằng word instead.`
    const line = s.line === 6 ? c.six : c.eight
    const context = { before: line[s.syllable - 2], after: line[s.syllable] }
    return `- For ${where}, use a word that rhymes with "${s.rhymeWith}" and fits the meaning, e.g. one of: ${rhymeCandidates(s.rhymeWith, 18, used, context).join(', ')}. Reword the end of that line around it so it stays natural.`
  })
  if (check.unseen.length)
    hints.push(
      `- Replace ${check.unseen.map((p) => `"${p}"`).join(', ')} with ordinary words a Vietnamese speaker would really put together, keeping the syllable count.`,
    )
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
  return `You are a strict Vietnamese editor checking machine-written lục bát poems for the greeting card described in the system prompt. The meter is already checked; judge only the language. Most machine-written poems have at least one bad line, so read every line carefully.

A line is BAD if a native speaker would not say or write it: a made-up or ungrammatical phrase, a word that is only there to rhyme and doesn't fit, a filler word, a wrong pronoun or kinship term, or it doesn't make sense with the lines around it.
Bad lines from earlier attempts:
- "Con nhớ bà lan hồ bồ để nhà" (nonsense)
- "Con xin chúc mẹ khoẻ cơm vui nhà" ("khoẻ cơm vui nhà" is not Vietnamese)
- "Mỗi lần thấy anh người tình thật nha" (broken grammar, filler "nha")
- "Ngày yêu của chúng tôi già" ("chúng tôi" between partners, "già" forced by the rhyme)
- "Sinh nhật ba luôn tràn ta" (meaningless)
Good lines: "Con xa vẫn nhớ bữa cơm quê nhà", "Chúc thầy mạnh khoẻ bình an".

Then score each poem 1–5: 5 = a native speaker would happily write it on a card; 4 = good, one tiny awkwardness; 3 = understandable but forced; 1–2 = has nonsense. A poem with any bad line scores at most 3.

${poems.map((p, i) => `Poem ${i + 1}:\n${p.split('\n').map((l, k) => `${k + 1}. ${l}`).join('\n')}`).join('\n\n')}

Answer with JSON only: [{"i": 1, "bad": [line numbers], "score": 3}, …] with one entry per poem.`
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
  const { drafts, followDrafts, budgetMs, writerReasoning, judgeReasoning, keep = [], now = Date.now } = {
    ...LUCBAT_DEFAULTS,
    ...opts,
  }
  const keepKeys = new Set(keep.flatMap((w) => syllables(w)).map(toneKey))
  const start = now()
  const deadline = start + budgetMs
  const left = () => deadline - now()
  const steps: string[] = []
  const errors: unknown[] = []
  const gen = (prompt: string, temperature: number, maxTokens = 300, reasoning = writerReasoning) =>
    generate({ system, prompt, temperature, maxTokens, ...(reasoning ? { reasoning } : {}) })

  // 1. plan
  const [planRaw] = await settleBy([gen(planPrompt(), 0.7, 250, undefined)], start + Math.min(3000, budgetMs / 3), now, errors)
  const planned = planRaw ? parseIdeas(planRaw) : undefined
  const ideas = planned ?? [
    'Một kỷ niệm hoặc hình ảnh gần gũi về người nhận.',
    'Lời chúc cho dịp này, gắn với hình ảnh đó.',
  ]
  steps.push(planned ? `Lập ý: ${ideas.join(' / ')}` : 'Lập ý: dùng ý mặc định')

  type Attempt = { c: Couplet; prev?: Couplet }
  // Drafts that copy an example line are dropped, not repaired
  const attempt = (prev?: Couplet) => (raw: string) => {
    const c = parseNumbered(raw)
    return c && !copiesExample(c) ? { c, prev } : undefined
  }
  const check = (a: Attempt) => checkCouplet(a.c, a.prev?.eight[7], keepKeys)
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
    if (env('LUCBAT_DEBUG'))
      for (const a of parsed) console.error(`[${label}] ${coupletText(a.c).replace('\n', ' / ')}  ✗ ${check(a).errors.join(' ')}`)
    let passing = parsed.filter((a) => check(a).ok)
    const meterOk = parsed.filter((a) => !check(a).errors.some((e) => !e.includes('not natural Vietnamese'))).length
    let note = `${label}: ${prompts.length} bản → ${meterOk} đúng luật → ${passing.length} đúng luật và tự nhiên`

    // Repair the closest failures (one round), only if there's time left for what comes after
    const failing = parsed
      .filter((a) => !check(a).ok)
      .sort((x, y) => coupletScore(x.c, x.prev?.eight[7], keepKeys) - coupletScore(y.c, y.prev?.eight[7], keepKeys))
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
        Array.from({ length: drafts }, (_, i) => ({ prompt: draftPrompt(ideas[0], VARIANTS[i % VARIANTS.length], undefined, i) })),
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
        prompt: draftPrompt(ideas[1], VARIANTS[(p * followDrafts + i + 3) % VARIANTS.length], prev, p * followDrafts + i + 1),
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
  // Too few linked 4-line poems: a single 6/8 couplet is a complete lục bát too, and far easier to get right
  if (texts.length < 3) {
    const short = firsts.slice(0, 3 - texts.length).map(coupletText)
    if (short.length) steps.push(`Thêm ${short.length} bài 2 câu (một cặp lục bát)`)
    texts.push(...short)
  }
  if (!texts.length) return { poems: [], steps }

  // 5. judge naturalness line by line; natural = no bad line and score >= MIN_NATURAL
  const [rankRaw] = await settleBy(
    [gen(rankPrompt(texts), 0, 600, judgeReasoning)],
    Math.max(deadline, now() + (judgeReasoning ? 10000 : 2000)),
    now,
    errors,
  )
  const verdicts = rankRaw ? parseVerdicts(rankRaw, texts.length) : texts.map(() => undefined)
  const poems = texts
    .map((text, i) => {
      const v = verdicts[i]
      const score = v?.bad.length ? Math.min(v.score ?? 3, 3) : v?.score
      return { text, score, badLines: v?.bad.length ? v.bad : undefined, natural: (score ?? 0) >= MIN_NATURAL }
    })
    .sort(
      (a, b) =>
        (b.score ?? 0) - (a.score ?? 0) ||
        fluency(syllables(b.text.replace(/\n/g, ' '))) - fluency(syllables(a.text.replace(/\n/g, ' '))),
    )
  steps.push(
    verdicts.some((v) => v !== undefined)
      ? `Chấm độ tự nhiên: ${poems.map((p) => `${p.score ?? '?'}${p.badLines ? ` (câu ${p.badLines.join(',')} gượng)` : ''}`).join(' · ')} (đạt từ ${MIN_NATURAL})`
      : 'Chấm độ tự nhiên: không chấm được',
  )
  steps.push(`Tổng thời gian ${((now() - start) / 1000).toFixed(1)} s`)
  return { poems, steps }
}
