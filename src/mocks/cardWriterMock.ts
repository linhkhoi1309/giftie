import type { CardOption, CardStyle, ComposeCardRequest, Recipient } from '../shared/contracts'

// Stand-in for the compose_card writer (PLAN.md B2.2) behind POST /cards/compose while VITE_MOCK_API=true.
// Canned texts per style, filled with the recipient's kinship term ({k}) and how the sender refers to
// themselves ({self}). The lục bát options are real 6-8 verses with correct rhymes, so the "verse checked"
// badge is honest. The real writer (Nova + poem checker) replaces all of this.

const VI: Record<CardStyle, string[]> = {
  wishes: [
    '{K} ơi, chúc {k} tuổi mới thật nhiều sức khoẻ, luôn vui vẻ và cười thật nhiều. {Self} thương {k} nhiều lắm!',
    'Sinh nhật vui vẻ nha {k}! Mong mọi điều tốt đẹp nhất sẽ đến với {k} trong năm nay.',
    'Cảm ơn {k} vì đã luôn ở bên {self}. Chúc {k} một ngày sinh nhật thật ấm áp và bình an.',
  ],
  luc_bat: [
    'Hôm nay tuổi mới sang trang\nGửi {k} lời chúc rộn ràng yêu thương\nMong {k} vui khoẻ an khương\nNgày ngày hạnh phúc, con đường thênh thang',
    'Tuổi mới thêm một mùa xuân\nChúc {k} vui khoẻ, muôn phần bình an\nNụ cười rạng rỡ thênh thang\nBao điều may mắn ngập tràn quanh {k}',
    'Bao năm vất vả vì nhau\nHôm nay {self} chúc trước sau vẹn tròn\nChúc {k} khoẻ mãi không mòn\nNiềm vui đầy ắp như còn tuổi xuân',
  ],
  verse_4: ['Tuổi mới an vui\nNụ cười rạng ngời\nSức khoẻ dồi dào\nHạnh phúc tuyệt vời'],
  verse_5: ['Tuổi mới thêm niềm vui\nNắng hồng soi lối đi\nChúc {k} luôn khoẻ mạnh\nHạnh phúc chẳng xa chi'],
  cau_doi: [
    'Phúc như Đông Hải\nThọ tỷ Nam Sơn',
    'Tuổi mới thêm vui, nhà đầy tiếng cười\nNăm thêm sức khoẻ, đời trọn bình an',
    'Sức khoẻ dồi dào, trăm năm vui vẻ\nAn khang thịnh vượng, vạn sự như ý',
  ],
  funny: [
    'Chúc mừng sinh nhật! Tuổi mới chỉ thêm số, còn độ trẻ trung thì {k} cứ giữ nguyên nha 😄',
    'Hôm nay {k} được miễn rửa bát, {self} lo hết! Sinh nhật vui vẻ 🎂',
    'Thêm một tuổi là thêm một lý do để ăn bánh kem. Sinh nhật vui nha {k}!',
  ],
  formal: [
    'Kính chúc {k} tuổi mới dồi dào sức khoẻ, an khang và hạnh phúc.',
    'Nhân dịp sinh nhật, {self} kính chúc {k} vạn sự như ý, gia đình luôn bình an.',
    'Kính chúc {k} một năm mới tràn đầy niềm vui, sức khoẻ và thành công.',
  ],
  romantic: [
    'Cảm ơn {k} đã đến bên {self}. Mỗi ngày có {k} đều là một ngày đẹp 💕',
    'Chúc {k} sinh nhật thật ngọt ngào, như cách {k} làm {self} hạnh phúc mỗi ngày.',
    'Thêm một năm thương {k}, và {self} vẫn muốn thương thêm thật nhiều năm nữa.',
  ],
}

const EN: string[] = [
  'Happy birthday! Wishing you good health, lots of laughter and all the little joys this year.',
  'Another year, another reason to celebrate you. Have the warmest, happiest birthday!',
  'Thank you for always being there. May this year bring you peace, health and happiness.',
]

const POEMS: CardStyle[] = ['luc_bat', 'verse_4', 'verse_5']

// How Khôi refers to himself when writing to each relationship (xưng hô)
const selfTerm: Record<string, string> = { mother: 'con', father: 'con', partner: 'anh', mentor: 'em', friend: 'tui' }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function fill(text: string, k: string, self: string) {
  return text
    .replaceAll('{K}', cap(k))
    .replaceAll('{k}', k)
    .replaceAll('{Self}', cap(self))
    .replaceAll('{self}', self)
    .split('\n')
    .map(cap)
    .join('\n')
}

// First sentence (prose) or first two lines (verse)
function shorten(text: string) {
  if (text.includes('\n')) return text.split('\n').slice(0, 2).join('\n')
  const first = text.match(/^.+?[.!?](\s|$)/)?.[0].trim()
  return first && first.length < text.length ? first : text
}

// "Fix spelling" stand-in: spacing around punctuation, capital first letter, closing full stop
const tidy = (draft: string) =>
  cap(
    draft
      .replace(/\s+([,.!?])/g, '$1')
      .replace(/([,.!?])(?=[^\s,.!?])/g, '$1 ')
      .replace(/[ \t]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .trim(),
  ).replace(/([^.!?…😄🎂💕])$/u, '$1.')

export function composeCardMock(req: ComposeCardRequest, recipient?: Recipient): CardOption[] {
  const k = recipient?.kinshipTerm ?? 'bạn'
  const self = selfTerm[recipient?.relationship ?? ''] ?? 'mình'
  const style: CardStyle = req.refine === 'funnier' ? 'funny' : req.style
  const option = (message: string, s: CardStyle = style): CardOption => ({
    message,
    style: s,
    verseChecked: POEMS.includes(s) || undefined,
  })

  if (req.refine === 'fix_spelling') return [option(tidy(req.draft ?? ''), 'wishes')]
  if (req.refine === 'shorter') {
    const short = shorten(req.draft ?? '')
    return [option(short), ...VI[style].slice(0, 2).map((t) => option(shorten(fill(t, k, self))))]
  }
  if (req.refine === 'add_name' && req.draft) {
    const greeting = `Gửi ${recipient?.name ?? cap(k)} thương yêu,`
    return [
      option(`${greeting}\n${req.draft}`, req.style),
      option(`${req.draft}\n— Gửi ${recipient?.name ?? cap(k)}`, req.style),
    ]
  }

  let texts = (VI[style].length ? VI[style] : VI.wishes).map((t) => fill(t, k, self))
  if (req.mode === 'polish' && req.draft) {
    // Keep the user's words, offer three tidier takes in the chosen style
    const draft = tidy(req.draft)
    texts = [draft, `${draft} ${shorten(texts[0])}`, `${shorten(texts[1])} ${draft}`]
  }
  if (req.length === 'short') texts = texts.map(shorten)
  if (req.memories?.length && !POEMS.includes(style) && style !== 'cau_doi')
    texts[0] = `${texts[0]} ${cap(self)} vẫn nhớ: ${req.memories[0].replace(/[.!]$/, '')}.`
  if (req.language === 'en') return EN.map((t) => option(req.length === 'short' ? shorten(t) : t, 'wishes'))
  if (req.language === 'both') texts = texts.map((t, i) => `${t}\n\n${shorten(EN[i % EN.length])}`)
  return texts.map((t) => option(t))
}
