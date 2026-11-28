import type { CardOption, CardStyle, ComposeCardRequest, OccasionType, Recipient } from '../../src/shared/contracts'
import type { Generate } from './bedrock'
import { makeScaffold, parseScaffoldAnswer, scaffoldErrors, scaffoldPrompt, type Scaffold } from './lucBatScaffold'
import { checkVerse, verseScore, type VerseCheck } from './poem'

// The card writer (PLAN.md B2.2): POST /cards/compose (Card studio) and the agent's compose_card tool.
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

function systemPrompt(req: ComposeCardRequest, ctx: WriterContext): string {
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
    `Style: ${STYLE[req.style]}.`,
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
  scaffold?: Scaffold
}

async function writeVerse(
  req: ComposeCardRequest,
  system: string,
  generate: Generate,
  rng: () => number,
): Promise<CardOption[]> {
  const check = (text: string) => checkVerse(versePart(text, req), req.style)
  // Fresh lục bát gets a rhyme scaffold per draft (lucBatScaffold.ts); polish / refine keep the user's words
  const scaffolded = req.style === 'luc_bat' && !req.refine && req.mode !== 'polish'
  const read = (raw: string, s?: Scaffold) => (s && parseScaffoldAnswer(raw)) || cleanCardText(raw)

  const attempt = async (prompt: string, temperature: number, scaffold?: Scaffold): Promise<Draft | undefined> => {
    const text = read(await generate({ system, prompt, temperature, maxTokens: scaffold ? 500 : 400 }), scaffold)
    return text ? { text, check: check(text), scaffold } : undefined
  }
  const settle = async (tries: Promise<Draft | undefined>[]) =>
    (await Promise.allSettled(tries)).flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []))

  let drafts = await settle(
    ANGLES.slice(0, CANDIDATES).map((angle) => {
      const s = scaffolded ? makeScaffold(rng) : undefined
      return s ? attempt(scaffoldPrompt(s, angle), 0.8, s) : attempt(taskPrompt(req, angle), 0.9)
    }),
  )

  for (let round = 0; round < RETRY_ROUNDS && drafts.filter((d) => d.check.ok).length < 3; round++) {
    const failing = drafts
      .filter((d) => !d.check.ok)
      .sort((a, b) => verseScore(a.check) - verseScore(b.check))
      .slice(0, 3)
    if (!failing.length) break
    drafts = [
      ...drafts,
      ...(await settle(
        failing.map((d) => {
          const problems = [...d.check.errors, ...(d.scaffold ? scaffoldErrors(d.text, d.scaffold) : [])]
          const fix = `This draft breaks the verse rules:\n${d.text}\n\nProblems:\n- ${problems.join('\n- ')}\n\n`
          return d.scaffold
            ? attempt(`${fix}${scaffoldPrompt(d.scaffold, 'Fix every problem.')}`, 0.6, d.scaffold)
            : attempt(
                `${fix}Write a corrected version that follows every rule. Count the syllables of each line before answering. Output only the poem.`,
                0.7,
              )
        }),
      )),
    ]
  }

  const seen = new Set<string>()
  return drafts
    .sort((a, b) => verseScore(a.check) - verseScore(b.check))
    .filter((d) => !seen.has(d.text) && seen.add(d.text))
    .slice(0, 3)
    .map((d) => ({ message: d.text, style: req.style, verseChecked: d.check.ok || undefined }))
}

export async function composeCard(
  req: ComposeCardRequest,
  ctx: WriterContext,
  generate: Generate,
  rng: () => number = Math.random,
): Promise<CardOption[]> {
  const system = systemPrompt(req, ctx)
  if (VERSE_STYLES.includes(req.style) && req.refine !== 'fix_spelling') return writeVerse(req, system, generate, rng)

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
