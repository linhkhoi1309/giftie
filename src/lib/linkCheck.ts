import type { UiBlock } from '../shared/contracts'

// Scam-link rules (PLAN.md B4.5), shared by the backend's POST /link-check + check_link_safety and the mock API.
// A plain rule set over the URL and the message around it; the link itself is never opened. The backend adds a
// Nova Micro reading of the message on top, which can only raise the verdict. Reasons are Vietnamese because the
// demo personas are.

type Verdict = Extract<UiBlock, { kind: 'link_verdict' }>

const OFFICIAL: Record<string, string> = {
  'momo.vn': 'MoMo',
  'shopee.vn': 'Shopee',
  'tiki.vn': 'Tiki',
  'lazada.vn': 'Lazada',
  'grab.com': 'Grab',
  'vnexpress.net': 'VnExpress',
}
const BRANDS = ['momo', 'shopee', 'tiki', 'lazada', 'vietcombank', 'techcombank', 'zalopay']
const RISKY_TLDS = ['xyz', 'top', 'click', 'icu', 'online', 'site', 'live', 'cc', 'buzz', 'rest', 'monster']
const SHORTENERS = ['bit.ly', 'tinyurl.com', 'cutt.ly', 't.ly', 'shorturl.at', 'rb.gy', 'is.gd']
const BAIT = ['nhan-qua', 'nhanqua', 'qua-tang', 'quatang', 'mien-phi', 'free', 'trung-thuong', 'trungthuong', 'voucher', 'claim', 'reward', 'lixi', 'li-xi']
const PHISH = ['dang-nhap', 'dangnhap', 'login', 'verify', 'xac-minh', 'otp']
const URGENT = ['5 phút', '10 phút', 'trong hôm nay', 'hết hạn', 'gấp', 'chỉ còn', 'ngay lập tức', 'cuối cùng', 'expires', 'urgent']
const SECRETS = ['otp', 'mật khẩu', 'mã xác nhận', 'mã xác thực', 'password', 'số thẻ', 'cvv']

// The first http(s) link in a pasted message, or a bare domain like "momo-qua.xyz/nhan"
export function extractUrl(input: string): string | undefined {
  const match = input.match(/https?:\/\/[^\s"'<>]+/i) ?? input.match(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[^\s"'<>]*)?/i)
  return match?.[0].replace(/[).,!?]+$/, '')
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')

export function checkLink(input: string, text = ''): Verdict {
  const raw = extractUrl(input) ?? input.trim()
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return verdict(raw, 'suspicious', ['Không đọc được địa chỉ này. Hãy cẩn thận với link không rõ ràng.'])
  }

  const host = url.hostname.replace(/^www\./, '').toLowerCase()
  const path = fold(decodeURIComponent(url.pathname + url.search))
  const message = `${input} ${text}`.toLowerCase()
  const danger: string[] = []
  const warn: string[] = []

  const official = Object.keys(OFFICIAL).find((d) => host === d || host.endsWith(`.${d}`))
  if (!official) {
    const brand = BRANDS.find((b) => fold(host).replace(/0/g, 'o').replace(/1/g, 'i').includes(b))
    if (brand) danger.push(`Tên miền "${host}" giả dạng ${brand === 'momo' ? 'MoMo' : brand} nhưng không phải trang chính thức.`)
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) warn.push('Link trỏ thẳng tới địa chỉ IP thay vì tên miền, thường gặp ở trang lừa đảo.')
  const tld = host.split('.').at(-1) ?? ''
  if (RISKY_TLDS.includes(tld)) warn.push(`Đuôi tên miền ".${tld}" rẻ và hay được dùng cho trang lừa đảo.`)
  if (SHORTENERS.includes(host)) warn.push('Link rút gọn che giấu trang đích thật.')
  if (url.protocol === 'http:' && /^http:/i.test(raw)) warn.push('Trang không dùng HTTPS: dữ liệu bạn nhập có thể bị đọc trộm.')
  if (!official && BAIT.some((w) => path.includes(w) || fold(host).includes(w)))
    warn.push('Đường link mời "nhận quà / voucher miễn phí", kiểu mồi nhử quen thuộc.')
  if (!official && PHISH.some((w) => path.includes(w))) warn.push('Trang yêu cầu đăng nhập hoặc xác minh tài khoản ngoài ứng dụng chính thức.')
  if (URGENT.some((w) => message.includes(w))) warn.push('Tin nhắn tạo cảm giác gấp gáp để bạn không kịp suy nghĩ.')
  if (SECRETS.some((w) => message.includes(w))) danger.push('Yêu cầu OTP / mật khẩu / số thẻ: MoMo và ngân hàng không bao giờ hỏi những thông tin này.')

  if (danger.length || warn.length >= 2) return verdict(url.href, 'dangerous', [...danger, ...warn])
  if (warn.length) return verdict(url.href, 'suspicious', warn)
  return verdict(url.href, 'safe', [
    official ? `Tên miền chính thức của ${OFFICIAL[official]}.` : 'Không thấy dấu hiệu lừa đảo quen thuộc.',
    ...(url.protocol === 'https:' ? ['Kết nối được mã hoá (HTTPS).'] : []),
  ])
}

const verdict = (url: string, v: Verdict['verdict'], reasons: string[]): Verdict => ({
  blockId: `b-link-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  kind: 'link_verdict',
  url,
  verdict: v,
  reasons,
})
