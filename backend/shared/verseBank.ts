import type { OccasionType } from '../../src/shared/contracts'

// Lục bát stanza bank (B2.2, after the live tests of 28/11: Nova 2 Lite can't write natural lục bát, even with
// a checker, repairs and a corpus word-pair gate). Like Zalo's Thiệp AI, the verse comes from a prepared bank;
// the personal part is a prose line Nova writes under it (cardWriter.ts).
//
// Slots: {k} = how the sender addresses the recipient (mẹ, ba, anh, chị, cô, em, bạn, con, cháu…), {s} = how
// the sender calls themselves (con, em, anh, mình, cháu). Capitalised {K}/{S} start a line. Slots are one
// syllable and never sit on a rhyme syllable, so every fill keeps the meter; verseBank.test.ts fills every
// stanza with every term its audiences use and runs the verse checker and the corpus word-pair check.
//
// Written for Giftie (original text). A native speaker should read new stanzas before they ship.

export type Audience = 'parent' | 'partner' | 'senior' | 'teacher' | 'peer' | 'junior' | 'any'

export interface Stanza {
  id: string
  occasions: OccasionType[]
  audiences: Audience[]
  text: string // 4 lines, 6/8/6/8
  // How long the relationship sounds: 'long' says "bao năm" (many years), 'first' is for a first anniversary.
  // Live test 28/11: for "kỷ niệm 1 năm", Nova picked a "Bao năm mình đã bên nhau" stanza.
  span?: 'long' | 'first'
}

export const STANZAS: Stanza[] = [
  // ---- parents and elders (s = con / cháu) ----
  {
    id: 'parent-bd-1',
    occasions: ['birthday'],
    audiences: ['parent'],
    text: 'Mừng {k} thêm một tuổi vàng\n{S} mong {k} mãi an khang, mỗi ngày\nBao năm {k} đã đắng cay\nGiờ mong {k} khoẻ, sum vầy cháu con',
  },
  {
    id: 'parent-bd-2',
    occasions: ['birthday'],
    audiences: ['parent'],
    text: 'Sáng nay ấm chén trà thơm\n{S} xa vẫn nhớ bữa cơm quê nhà\nMừng {k} thêm tuổi chưa già\nMắt cười vẫn sáng như là ngày xưa',
  },
  {
    id: 'parent-bd-3',
    occasions: ['birthday'],
    audiences: ['parent'],
    text: '{K} ơi tuổi mới thêm xuân\n{S} mong {k} khoẻ trăm phần bình an\nBao nhiêu năm tháng gian nan\nNay {s} xin gửi muôn vàn yêu thương',
  },
  {
    id: 'parent-bd-4',
    occasions: ['birthday', 'other'],
    audiences: ['parent'],
    text: 'Bên {k} từ thuở thơ ngây\n{S} nay khôn lớn đong đầy yêu thương\nĐường đời dù có gió sương\n{S} luôn nhớ mãi con đường về nhà',
  },
  {
    id: 'parent-bd-5',
    occasions: ['birthday'],
    audiences: ['parent'],
    text: 'Chúc {k} mạnh khoẻ chẳng già\nMắt cười tươi sáng như là ngày xưa\nBao năm dãi nắng dầm mưa\n{K} lo cho {s} sớm trưa nhọc nhằn',
  },
  {
    id: 'parent-bd-6',
    occasions: ['birthday'],
    audiences: ['parent'],
    text: '{K} ngồi bên ấm trà xanh\nChúc {k} vui khoẻ, an lành, vẹn tròn\nNiềm vui có cháu có con\nNụ cười, sức khoẻ vẫn còn như xưa',
  },
  {
    id: 'parent-tet-1',
    occasions: ['tet'],
    audiences: ['parent'],
    text: 'Xuân về mai nở vàng sân\n{S} xin chúc {k} trăm phần bình an\nBao năm vất vả gian nan\nXuân này {k} hưởng muôn vàn niềm vui',
  },

  // ---- partners (k = em / anh, s = anh / em) ----
  {
    id: 'partner-anni-1',
    span: 'long',
    occasions: ['anniversary', 'other'],
    audiences: ['partner'],
    text: 'Bao năm mình đã bên nhau\nVẫn thương như thuở ban đầu, ngày xưa\nQua bao nắng sớm chiều mưa\n{S} vẫn bên {k} như vừa hôm qua',
  },
  {
    id: 'partner-anni-2',
    occasions: ['anniversary'],
    audiences: ['partner'],
    text: 'Hôm nay kỷ niệm ngày đầu\nCảm ơn {k} đã cùng nhau đi về\nDù cho bão tố, bộn bề\nVẫn luôn tay nắm, vai kề bên {k}',
  },
  {
    id: 'partner-anni-first',
    span: 'first',
    occasions: ['anniversary'],
    audiences: ['partner'],
    text: 'Một năm mình đã có nhau\nVẫn như ngày ấy, ban đầu ngẩn ngơ\nBao nhiêu kỷ niệm như mơ\nCòn bao năm nữa đợi chờ phía sau',
  },
  {
    id: 'partner-love-1',
    occasions: ['anniversary', 'other', 'women_day'],
    audiences: ['partner'],
    text: 'Giữa bao nhiêu kẻ bao người\n{S} thương nhất mỗi nụ cười {k} thôi\nTừ ngày tay nắm không rời\nYêu {k} nhất ở trên đời, {k} ơi',
  },
  {
    id: 'partner-bd-1',
    occasions: ['birthday'],
    audiences: ['partner'],
    text: 'Mừng ngày {k} đến cõi đời\n{S} xin gửi trọn ngàn lời yêu thương\nBên nhau qua những con đường\nMình cùng đi tiếp, gió sương chẳng sờn',
  },
  {
    id: 'women-1',
    occasions: ['women_day'],
    audiences: ['any'],
    text: 'Tháng ba hoa nở khắp nơi\nGửi {k} một đóa, một lời yêu thương\nChúc {k} tươi thắm như hương\nNụ cười rạng rỡ trên đường {k} đi',
  },
  {
    id: 'women-2',
    occasions: ['women_day'],
    audiences: ['any'],
    text: 'Ngày hai mươi tháng mười này\nChúc {k} xinh đẹp, ngập đầy yêu thương\nHoa hồng khoe sắc bên đường\nNhư {k} tươi thắm, vấn vương nụ cười',
  },

  // ---- bosses, mentors, clients, older colleagues (s = em) ----
  {
    id: 'senior-bd-1',
    occasions: ['birthday'],
    audiences: ['senior', 'teacher'],
    text: 'Chúc {k} tuổi mới an khang\nĐường xa vạn dặm vững vàng bước chân\nCông thành danh toại, muôn phần\nGia đình êm ấm, xa gần mến yêu',
  },
  {
    id: 'senior-thanks-1',
    occasions: ['thank_you', 'farewell', 'teacher_day', 'other'],
    audiences: ['senior', 'teacher'],
    text: 'Cảm ơn {k} đã chỉ đường\nBao ngày bỡ ngỡ, {k} thường ở bên\nƠn này em mãi không quên\nChúc {k} vui khoẻ, vững bền thành công',
  },
  {
    id: 'senior-thanks-2',
    occasions: ['thank_you', 'tet'],
    audiences: ['senior'],
    text: 'Cảm ơn {k} suốt năm qua\nĐồng hành, tin tưởng, thật là quý thay\nNăm mới vạn sự đủ đầy\nChúc {k} sức khoẻ, ngày ngày thành công',
  },
  {
    id: 'senior-tet-1',
    occasions: ['tet'],
    audiences: ['senior', 'teacher'],
    text: 'Chúc {k} năm mới an khang\nĐường xa vạn dặm vững vàng bước chân\nXuân sang lộc đến muôn phần\nGia đình êm ấm, xa gần đều vui',
  },

  // ---- teachers (k = cô / thầy, s = em) ----
  {
    id: 'teacher-1',
    occasions: ['teacher_day'],
    audiences: ['teacher'],
    text: 'Nhớ ơn {k} dạy bao ngày\nÂn cần dìu dắt, đong đầy yêu thương\nHôm nay rộn rã sân trường\nChúc {k} khoẻ mạnh, mãi vương nụ cười',
  },
  {
    id: 'teacher-2',
    occasions: ['teacher_day'],
    audiences: ['teacher'],
    text: 'Bao mùa phấn trắng bảng đen\nLời {k} như thể ngọn đèn đêm thâu\nƠn {k} em nhớ thật sâu\nChúc {k} mạnh khoẻ, dài lâu an lành',
  },
  {
    id: 'teacher-tet-1',
    occasions: ['tet'],
    audiences: ['teacher'],
    text: 'Mùa xuân em gửi lời chào\nChúc {k} năm mới dồi dào an khang\nLời {k} dạy mãi vang vang\nTheo em từng bước vững vàng đường xa',
  },

  // ---- friends and peers ----
  {
    id: 'peer-bd-1',
    span: 'long',
    occasions: ['birthday'],
    audiences: ['peer'],
    text: 'Tuổi mới chúc {k} thật nhiều\nNiềm vui, sức khoẻ, mọi điều như mơ\nBao năm thân thiết đến giờ\nCòn nhiều kỷ niệm đợi chờ phía sau',
  },
  {
    id: 'farewell-1',
    occasions: ['farewell'],
    audiences: ['senior', 'peer'],
    text: '{K} đi đường mới thênh thang\nMong {k} chân bước vững vàng đường xa\nNhững ngày bên nhau đã qua\nMọi người nhớ mãi như là mới đây',
  },

  // ---- children, nieces and nephews (k = con / cháu) ----
  {
    id: 'junior-bd-1',
    occasions: ['birthday'],
    audiences: ['junior'],
    text: 'Mừng {k} tuổi mới thật xinh\nNgoan ngoãn, khoẻ mạnh, thông minh mỗi ngày\nChúc {k} học giỏi hăng say\nLớn lên vững bước, tung bay khắp trời',
  },

  // ---- anyone ----
  {
    id: 'any-bd-1',
    occasions: ['birthday'],
    audiences: ['any'],
    text: 'Chúc {k} tuổi mới bình an\nNiềm vui, sức khoẻ, muôn vàn điều hay\nBao nhiêu mong ước đủ đầy\nNăm nay như ý, tháng ngày thênh thang',
  },
  {
    id: 'any-tet-1',
    occasions: ['tet'],
    audiences: ['any'],
    text: 'Chúc {k} năm mới an khang\nSức khoẻ dồi dào, vững vàng bình an\nXuân sang hoa nở muôn ngàn\nCầu cho vạn sự an nhàn thảnh thơi',
  },
  {
    id: 'any-tet-2',
    occasions: ['tet'],
    audiences: ['parent', 'senior', 'teacher', 'partner', 'peer'],
    text: 'Xuân về rộn rã muôn nhà\n{S} xin gửi tặng món quà đầu xuân\nChúc {k} sức khoẻ mười phần\nNăm mới may mắn, xa gần đều vui',
  },
  {
    id: 'any-thanks-1',
    occasions: ['thank_you', 'other'],
    audiences: ['any'],
    text: 'Cảm ơn {k} đã ở bên\nNhững ngày khó nhọc, chẳng quên ân tình\nGửi {k} món quà xinh xinh\nThay lời cảm tạ, tâm tình gửi trao',
  },
  {
    id: 'any-gift-1',
    occasions: ['other', 'birthday', 'anniversary', 'thank_you', 'women_day', 'farewell'],
    audiences: ['any'],
    text: 'Gửi {k} một chút quà xinh\nThay lời muốn nói, chân tình gửi trao\nMong {k} vui khoẻ dồi dào\nNgày nào cũng có ngọt ngào niềm vui',
  },
  {
    id: 'any-gift-2',
    occasions: ['other', 'thank_you', 'farewell', 'anniversary', 'teacher_day', 'women_day', 'birthday'],
    audiences: ['any'],
    text: 'Món quà nho nhỏ hôm nay\nGửi theo lời chúc, đong đầy yêu thương\nMong {k} vui bước trên đường\nBình an, như ý, bốn phương thuận hòa',
  },
  {
    id: 'any-wish-1',
    occasions: ['other', 'farewell', 'thank_you', 'birthday'],
    audiences: ['any'],
    text: 'Đôi dòng gửi tới, thay lời\nChúc {k} vui khoẻ, rạng ngời ngày mai\nĐường đời dù có chông gai\nVẫn luôn vững bước, tương lai sáng tươi',
  },
  {
    id: 'wedding-1',
    occasions: ['wedding'],
    audiences: ['any'],
    text: 'Trăm năm hạnh phúc bên nhau\nChúc cho đôi lứa trước sau một lòng\nĐôi bên thuận vợ thuận chồng\nBiển Đông cũng cạn, ước mong vẹn tròn',
  },
]

// ---------- who is who ----------

const PARENT = ['mother', 'father', 'mother-in-law', 'father-in-law', 'parent', 'grandmother', 'grandfather', 'grandparent']
const PARTNER = ['partner', 'wife', 'husband', 'girlfriend', 'boyfriend', 'fiancé', 'fiancée', 'spouse']
const SENIOR = ['boss', 'mentor', 'client', 'manager', 'senior', 'customer', 'partner-business']
const TEACHER = ['teacher', 'professor', 'tutor']
const PEER = ['friend', 'best friend', 'classmate', 'roommate', 'sibling']
const JUNIOR = ['niece', 'nephew', 'son', 'daughter', 'child', 'grandchild', 'student']

export function audienceOf(relationship: string | undefined, kinshipTerm: string | undefined): Audience {
  const r = (relationship ?? '').toLowerCase()
  const k = (kinshipTerm ?? '').toLowerCase().trim()
  if (PARENT.includes(r)) return 'parent'
  if (PARTNER.includes(r)) return 'partner'
  if (TEACHER.includes(r)) return 'teacher'
  if (SENIOR.includes(r)) return 'senior'
  if (JUNIOR.includes(r)) return 'junior'
  if (PEER.includes(r)) return 'peer'
  // Colleagues and others: by how the user addresses them
  if (['anh', 'chị', 'sếp', 'cô', 'chú', 'bác', 'thầy'].includes(k)) return 'senior'
  if (['em', 'con', 'cháu'].includes(k)) return 'junior'
  if (['bạn', 'cậu', 'mày'].includes(k)) return 'peer'
  return 'any'
}

const DEFAULT_K: Record<Audience, string> = {
  parent: 'mẹ',
  partner: 'em',
  senior: 'anh',
  teacher: 'cô',
  peer: 'bạn',
  junior: 'con',
  any: 'bạn',
}

// One-syllable term for {k}: the recipient's kinship term when it is one word ("mẹ", "sếp"), else a default
export function kinFor(audience: Audience, kinshipTerm?: string): string {
  const k = (kinshipTerm ?? '').trim().toLowerCase()
  return k && !/\s/.test(k) && /^\p{L}+$/u.test(k) ? k : DEFAULT_K[audience]
}

// {s}: how the sender calls themselves to this person
export function selfFor(audience: Audience, relationship?: string, kin?: string): string {
  const r = (relationship ?? '').toLowerCase()
  if (audience === 'parent') return ['grandmother', 'grandfather', 'grandparent'].includes(r) || kin === 'ông' || kin === 'bà' ? 'cháu' : 'con'
  if (audience === 'partner') return kin === 'em' ? 'anh' : 'em'
  if (audience === 'senior' || audience === 'teacher') return 'em'
  if (audience === 'peer') return 'mình'
  return 'mình'
}

const cap = (w: string) => w.charAt(0).toLocaleUpperCase('vi') + w.slice(1)

export function fillStanza(text: string, k: string, s: string): string {
  return text.replaceAll('{K}', cap(k)).replaceAll('{k}', k).replaceAll('{S}', cap(s)).replaceAll('{s}', s)
}

// "kỷ niệm 1 năm", "một năm yêu nhau", "first anniversary" in the card's notes
export function isFirstYear(texts: (string | undefined)[]): boolean {
  return texts.some((t) => !!t && /(^|[^\p{L}\d])(1|một)\s+năm(?![\p{L}])|first (year|anniversary)/iu.test(t))
}

// Stanzas for this occasion and person, most specific first: exact occasion + audience, then exact occasion
// for anyone, then general-purpose ones ('other') as filler. A first year drops "bao năm" stanzas; first-year
// stanzas only show when the notes say so.
export function stanzasFor(occasion: OccasionType, audience: Audience, firstYear = false): Stanza[] {
  const spanOk = (st: Stanza) => (firstYear ? st.span !== 'long' : st.span !== 'first')
  const fits = (st: Stanza) => spanOk(st) && (st.audiences.includes(audience) || st.audiences.includes('any'))
  const own = STANZAS.filter((st) => spanOk(st) && st.occasions.includes(occasion) && st.audiences.includes(audience))
  const shared = STANZAS.filter((st) => st.occasions.includes(occasion) && !own.includes(st) && fits(st))
  const filler = STANZAS.filter(
    (st) => !st.occasions.includes(occasion) && st.occasions.includes('other') && fits(st),
  )
  return [...own, ...shared, ...filler]
}
