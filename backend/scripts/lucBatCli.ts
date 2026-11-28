import { writeFileSync } from 'node:fs'
import type { ComposeCardRequest, OccasionType } from '../../src/shared/contracts'
import { generateText, type Generate } from '../shared/bedrock'
import { composeCard, type WriterContext } from '../shared/cardWriter'
import { checkVerse } from '../shared/poem'

// Live check of the lục bát writer (B2.2) against Nova, run from CloudShell by infra/try-lucbat.sh: writes real
// cards for the demo personas' recipients and saves them, with the pipeline steps, timing and model call count,
// to lucbat-results.txt for a native speaker to read. No DynamoDB, no deploy: the same composeCard the Lambdas use.

interface Case {
  sender: string
  toneSamples: string[]
  recipient: WriterContext['recipient']
  occasion: OccasionType
  memories?: string[]
}

const KHOI = {
  sender: 'Khôi',
  toneSamples: ['Chúc mẹ luôn khoẻ, cười nhiều hơn con nha.', 'Sinh nhật vui vẻ nha, nhớ ăn bánh thay phần tui 🎂'],
}
const LAN = { sender: 'Lan', toneSamples: ['Chúc anh tuổi mới thật nhiều sức khoẻ và thành công ạ!'] }
const HUNG = { sender: 'Hùng', toneSamples: ['Cảm ơn anh đã đồng hành cùng bên em suốt năm qua.'] }

const CASES: Case[] = [
  {
    ...KHOI,
    recipient: { name: 'Mẹ', relationship: 'mother', kinshipTerm: 'mẹ' },
    occasion: 'birthday',
    memories: ['Mẹ thích trà sen Tây Hồ, đang trồng 3 chậu lan hồ điệp ở ban công'],
  },
  {
    ...KHOI,
    recipient: { name: 'Vy', relationship: 'partner', kinshipTerm: 'em' },
    occasion: 'anniversary',
    memories: ['Vy đang học chụp film, thích máy ảnh cũ'],
  },
  { ...KHOI, recipient: { name: 'Ba', relationship: 'father', kinshipTerm: 'ba' }, occasion: 'birthday', memories: ['Ba thích cà phê phin và cờ tướng'] },
  { ...LAN, recipient: { name: 'Anh Minh', relationship: 'boss', kinshipTerm: 'anh' }, occasion: 'birthday' },
  {
    ...LAN,
    recipient: { name: 'Chị Thảo', relationship: 'colleague', kinshipTerm: 'chị' },
    occasion: 'farewell',
    memories: ['Chị Thảo thích trà, nến thơm và du lịch'],
  },
  { ...HUNG, recipient: { name: 'Ngân', relationship: 'partner', kinshipTerm: 'em' }, occasion: 'anniversary', memories: ['Ngân thích nhạc Trịnh'] },
  { ...HUNG, recipient: { name: 'Cô Hoa', relationship: 'teacher', kinshipTerm: 'cô' }, occasion: 'tet' },
  { ...HUNG, recipient: { name: 'Mẹ vợ', relationship: 'mother-in-law', kinshipTerm: 'mẹ' }, occasion: 'birthday', memories: ['Mẹ thích trà gừng, hay đi chùa'] },
]

// node lucbat-cli.mjs custom <sender> <recipient> <relationship> <kinshipTerm> <occasion> [memory…]: one card
if (process.argv[2] === 'custom') {
  const [sender, name, relationship, kinshipTerm, occasion, ...memories] = process.argv.slice(3)
  CASES.splice(0, CASES.length, {
    sender,
    toneSamples: [],
    recipient: { name, relationship, kinshipTerm },
    occasion: occasion as OccasionType,
    memories: memories.length ? memories : undefined,
  })
}
const only = process.argv[2] && process.argv[2] !== 'custom' ? Number(process.argv[2]) : undefined
const out: string[] = []
const log = (s = '') => {
  console.log(s)
  out.push(s)
}

let totalCalls = 0
let totalMs = 0
let badged = 0
let shown = 0
let ran = 0

for (const [i, c] of CASES.entries()) {
  if (only !== undefined && i + 1 !== only) continue
  let calls = 0
  const counting: Generate = (req) => {
    calls++
    return generateText(req)
  }
  const req: ComposeCardRequest = {
    mode: 'ai',
    style: 'luc_bat',
    length: 'medium',
    language: 'vi',
    occasionType: c.occasion,
    memories: c.memories,
  }
  const trace: string[] = []
  const started = Date.now()
  let options
  try {
    options = await composeCard(req, { senderName: c.sender, recipient: c.recipient, occasionType: c.occasion, toneSamples: c.toneSamples }, counting, trace)
  } catch (err) {
    log(`#${i + 1} ✗ ${(err as Error).name}: ${(err as Error).message}`)
    continue
  }
  const ms = Date.now() - started
  ran++
  totalCalls += calls
  totalMs += ms
  log(`#${i + 1} ${c.sender} → ${c.recipient?.name} · ${c.occasion}${c.memories ? ` · "${c.memories[0]}"` : ''}`)
  log(`   ${(ms / 1000).toFixed(1)} s · ${calls} lần gọi Nova`)
  for (const s of trace) log(`   ⚙ ${s}`)
  for (const [k, o] of options.entries()) {
    shown++
    if (o.verseChecked) badged++
    // The poem is what comes before the blank line; a personal prose line may follow
    const rules = checkVerse(o.message.split(/\n\s*\n/)[0], 'luc_bat').ok ? 'đúng luật' : 'SAI LUẬT'
    log(`   [${k + 1}] ${o.verseChecked ? '✓ badge' : '· no badge'} · ${rules}`)
    for (const line of o.message.split('\n')) log(`       ${line}`)
  }
  log()
}

log(`Tổng: ${badged}/${shown} bài có badge · trung bình ${(totalMs / 1000 / Math.max(1, ran)).toFixed(1)} s và ${(totalCalls / Math.max(1, ran)).toFixed(0)} lần gọi mỗi thiệp`)
writeFileSync('lucbat-results.txt', `${out.join('\n')}\n`)
console.log('\nĐã lưu: lucbat-results.txt')
