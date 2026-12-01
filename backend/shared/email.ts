import type { GiftEmail, Language, Order, Recipient } from '../../src/shared/contracts'
import { formatShortDate } from '../../src/lib/dates'

// The gift email (REFINEMENT.md): after a gift or a card + money transfer is paid, the recipient gets an email
// with what is coming and the link to their card. The Lambda role can't use SES (PLAN.md §2.1), so it goes
// through an email API over HTTPS, chosen by env vars set from CloudShell (infra/setup.sh):
//   EMAIL_PROVIDER = brevo (default) | resend, EMAIL_API_KEY, EMAIL_FROM (a verified sender), EMAIL_FROM_NAME
// Without a key nothing is sent and the order says so; the app then offers the sender's own mail app.
// Sending never blocks or undoes a payment: failures are recorded on the order, not thrown.

export interface Mail {
  to: string
  toName?: string
  subject: string
  html: string
  text: string
}

export type Send = (mail: Mail) => Promise<void>

const TIMEOUT_MS = 6_000

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 120

export function emailSender(env: Record<string, string | undefined> = process.env, fetchFn = fetch): Send | undefined {
  const key = env.EMAIL_API_KEY
  const from = env.EMAIL_FROM
  if (!key || !from) return undefined
  const fromName = env.EMAIL_FROM_NAME || 'Giftie'
  const provider = (env.EMAIL_PROVIDER || 'brevo').toLowerCase()

  return async (m) => {
    const [url, headers, body] =
      provider === 'resend'
        ? [
            'https://api.resend.com/emails',
            { authorization: `Bearer ${key}` },
            { from: `${fromName} <${from}>`, to: [m.to], subject: m.subject, html: m.html, text: m.text },
          ]
        : [
            'https://api.brevo.com/v3/smtp/email',
            { 'api-key': key },
            {
              sender: { email: from, name: fromName },
              to: [{ email: m.to, ...(m.toName ? { name: m.toName } : {}) }],
              subject: m.subject,
              htmlContent: m.html,
              textContent: m.text,
            },
          ]
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`${provider} ${res.status}: ${(await res.text()).slice(0, 200)}`)
  }
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const vnd = (n: number) => `${n.toLocaleString('vi-VN')}₫`

// What the email says: who it's from, what's coming (parcel with its slot, e-gift, or money), and the card link
export function giftEmail(f: {
  senderName: string
  recipient: Pick<Recipient, 'name'>
  order: Pick<Order, 'type' | 'items' | 'transferAmount' | 'deliverySlot' | 'delivery'>
  cardUrl?: string
  lang: Language
}): Pick<Mail, 'subject' | 'html' | 'text'> {
  const en = f.lang === 'en'
  const gifts = f.order.items.map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.name}` : i.name)).join(', ')
  const slot = f.order.deliverySlot
  const what =
    f.order.type === 'transfer'
      ? en
        ? `${vnd(f.order.transferAmount ?? 0)} with a card`
        : `${vnd(f.order.transferAmount ?? 0)} kèm một tấm thiệp`
      : gifts
  const when =
    f.order.type === 'transfer'
      ? en
        ? 'The money is already in your wallet.'
        : 'Tiền đã được chuyển vào ví của bạn.'
      : f.order.delivery?.to === 'sender'
        ? en
          ? `${f.senderName} will hand it to you in person.`
          : `${f.senderName} sẽ trao tận tay bạn.`
        : slot
        ? en
          ? `It arrives on ${formatShortDate(slot.date, 'en', true)}, ${slot.from}–${slot.to}.`
          : `Quà sẽ được giao ${formatShortDate(slot.date, 'vi', true)}, ${slot.from}–${slot.to}.`
        : en
          ? 'It is an e-gift: the code is ready to use.'
          : 'Đây là quà điện tử: mã quà đã sẵn sàng để dùng.'
  const subject = en ? `${f.senderName} sent you a gift 🎁` : `${f.senderName} gửi tặng bạn một món quà 🎁`
  const hello = en ? `Hi ${f.recipient.name},` : `Chào ${f.recipient.name},`
  const sent = en ? `${f.senderName} just sent you: ${what}.` : `${f.senderName} vừa gửi tặng bạn: ${what}.`
  const open = en ? 'Open your card' : 'Mở thiệp của bạn'
  const footer = en
    ? 'Sent with Giftie, a MoMo contest demo: the wallet and the delivery are simulated.'
    : 'Gửi qua Giftie, bản demo cho cuộc thi MoMo: ví và giao hàng là mô phỏng.'

  const text = [hello, '', sent, when, ...(f.cardUrl ? ['', `${open}: ${f.cardUrl}`] : []), '', footer].join('\n')
  const button = f.cardUrl
    ? `<p style="margin:24px 0"><a href="${escapeHtml(f.cardUrl)}" style="background:#a50064;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">${escapeHtml(open)} 💌</a></p>`
    : ''
  const html = `<!doctype html><html><body style="margin:0;background:#fdf2f8;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<div style="max-width:520px;margin:0 auto;padding:28px 20px">
<p style="font-size:40px;margin:0">🎁</p>
<p style="font-size:16px">${escapeHtml(hello)}</p>
<p style="font-size:16px"><strong>${escapeHtml(sent)}</strong></p>
<p style="font-size:15px">${escapeHtml(when)}</p>
${button}
<p style="font-size:12px;color:#6b7280;margin-top:32px">${escapeHtml(footer)}</p>
</div></body></html>`
  return { subject, html, text }
}

// Sends the gift email for a paid order, if the recipient has an email address. Returns what to store on the
// order, or undefined when there's nobody to email.
export async function sendGiftEmail(
  f: Parameters<typeof giftEmail>[0] & { recipient: Pick<Recipient, 'name' | 'email'> },
  send = emailSender(),
  now = new Date(),
): Promise<GiftEmail | undefined> {
  const to = f.recipient.email
  if (!to || !isEmail(to)) return undefined
  const at = now.toISOString()
  if (!send) return { to, status: 'not_configured', at }
  try {
    await send({ to, toName: f.recipient.name, ...giftEmail(f) })
    return { to, status: 'sent', at }
  } catch (err) {
    console.error(JSON.stringify({ msg: 'gift email failed', error: (err as Error).message }))
    return { to, status: 'failed', at }
  }
}
