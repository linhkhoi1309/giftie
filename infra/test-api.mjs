// Live API tests (docs/TESTING.md): every rule of docs/SPEC.md §9 through the deployed api, black-box. Run by
// infra/test-api.sh, which signs in the demo accounts and hands over their tokens:
//   khoi = a user who buys, lan = admin (temporarily in the Cognito group), hung = owner of a throwaway test shop.
// Writes only to the demo accounts (reset afterwards by seed.sh) and to the test shop, whose ids go to
// /tmp/test-api-created.json for clean-up. Exit code 1 if any check fails.
import fs from 'node:fs'

const API = process.env.API.replace(/\/$/, '')
const T = { khoi: process.env.TOKEN_KHOI, lan: process.env.TOKEN_LAN, hung: process.env.TOKEN_HUNG }
const PIN = process.env.DEMO_PIN
const RUN = Date.now().toString(36).slice(-5).toUpperCase()
const created = { shopId: undefined, products: [], offers: [], members: [] }
const results = []
let failed = 0

async function call(who, method, path, body) {
  const headers = { 'content-type': 'application/json' }
  if (who === 'bad') headers.authorization = 'Bearer not-a-token'
  else if (who) headers.authorization = `Bearer ${T[who]}`
  const r = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  let json = null
  try {
    json = await r.json()
  } catch {}
  return { status: r.status, body: json }
}

// The clean-up list is saved after every step, so a run that stops halfway still cleans up (infra/test-api.sh)
const saveCreated = () => fs.writeFileSync('/tmp/test-api-created.json', JSON.stringify(created))
function finish(extra) {
  saveCreated()
  fs.writeFileSync('/tmp/test-api-results.json', JSON.stringify(results, null, 1))
  if (extra) console.log(`
✗ the run stopped: ${extra}`)
  console.log(`
${results.length - failed}/${results.length} checks passed`)
  process.exit(failed || extra ? 1 : 0)
}
process.on('uncaughtException', (err) => finish(err.stack))
process.on('unhandledRejection', (err) => finish(err?.stack ?? String(err)))

function record(id, name, ok, detail = '') {
  saveCreated()
  results.push({ id, name, ok, detail })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${id.padEnd(6)} ${name}${ok ? '' : `  → ${detail}`}`)
}

// expect(id, name, res, status, code?) checks the HTTP status and, when given, the error code
function expect(id, name, res, status, code) {
  const ok = res.status === status && (!code || res.body?.error === code)
  record(id, name, ok, `got ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`)
  return ok
}
const check = (id, name, cond, detail) => record(id, name, !!cond, detail)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const section = (s) => console.log(`\n▸ ${s}`)

// Polls until f() returns something truthy (caches in other Lambda containers expire within a minute)
async function eventually(f, ms = 90_000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await f()
    if (v || Date.now() > end) return v
    await sleep(5_000)
  }
}

const balance = async (who) => (await call(who, 'GET', '/me')).body.walletBalance

// ================================================================ 9.1 roles and permissions
section('§9.1 roles and permissions')
expect('P0', 'anonymous /health is public', await call(null, 'GET', '/health'), 200)
expect('P0', 'anonymous private route → 401', await call(null, 'GET', '/me'), 401)
expect('P0', 'a bad token → 401', await call('bad', 'GET', '/me'), 401)
expect('P0', 'unknown public card → 404', await call(null, 'GET', '/public/cards/nope-nope'), 404)
expect('P1', 'a user can’t open the admin API', await call('khoi', 'GET', '/admin/partners'), 403, 'forbidden')
expect('P1', 'a user can’t open the shop portal', await call('khoi', 'GET', '/partner/me'), 403, 'forbidden')
expect('P1', 'admin opens the admin API', await call('lan', 'GET', '/admin/partners'), 200)
{
  const lanOrders = (await call('lan', 'GET', '/orders')).body ?? []
  if (lanOrders[0]) expect('P1', 'another user’s order id → 404, never their data', await call('khoi', 'GET', `/orders/${lanOrders[0].id}`), 404)
}

// ================================================================ 9.2 input domains
section('§9.2 input domains (boundary values)')
expect('D1', 'PIN of 5 digits refused when setting', await call('khoi', 'POST', '/me/pin', { pin: '48291' }), 400, 'invalid_pin')
expect('D1', 'PIN with a letter refused', await call('khoi', 'POST', '/me/pin', { pin: '48a913' }), 400, 'invalid_pin')
expect('D2', 'trivial PIN 111111 refused', await call('khoi', 'POST', '/me/pin', { pin: '111111' }), 400, 'weak_pin')
expect('D2', 'trivial PIN 987654 refused', await call('khoi', 'POST', '/me/pin', { pin: '987654' }), 400, 'weak_pin')

const me = (await call('khoi', 'GET', '/me')).body
expect('D3', 'name of 41 characters → 400', await call('khoi', 'PATCH', '/me', { name: 'x'.repeat(41) }), 400)
expect('D3', 'name of 40 characters → 200', await call('khoi', 'PATCH', '/me', { name: 'K'.repeat(40) }), 200)
await call('khoi', 'PATCH', '/me', { name: me.name })
expect('D4', 'txnCap −1 → 400', await call('khoi', 'PATCH', '/me', { txnCap: -1 }), 400)
expect('D4', 'txnCap 50,000,001 → 400', await call('khoi', 'PATCH', '/me', { txnCap: 50_000_001 }), 400)
expect('D4', 'txnCap 1.5 → 400', await call('khoi', 'PATCH', '/me', { txnCap: 1.5 }), 400)
expect('D4', 'txnCap as a string → 400', await call('khoi', 'PATCH', '/me', { txnCap: '100' }), 400)
expect('M7', 'lowering a cap needs no PIN', await call('khoi', 'PATCH', '/me', { txnCap: me.txnCap - 1 }), 200)
expect('M7', 'raising a cap without the PIN → 403', await call('khoi', 'PATCH', '/me', { txnCap: me.txnCap }), 403, 'wrong_pin')
expect('M7', 'raising a cap with the PIN → 200', await call('khoi', 'PATCH', '/me', { txnCap: me.txnCap, pin: PIN }), 200)

const person = (b) => call('khoi', 'POST', '/recipients', { relationship: 'friend', ...b })
expect('D5', 'person name of 61 characters → 400', await person({ name: 'x'.repeat(61) }), 400)
expect('D5', 'empty relationship → 400', await person({ name: 'QA', relationship: ' ' }), 400)
expect('D6', 'birthday 2026-02-30 → 400', await person({ name: 'QA', birthday: '2026-02-30' }), 400)
expect('D6', 'birthday 30/11/1990 → 400', await person({ name: 'QA', birthday: '30/11/1990' }), 400)
expect('D7', 'email a@b → 400', await person({ name: 'QA', email: 'a@b' }), 400, 'invalid_email')
expect('D8', '21 interests → 400', await person({ name: 'QA', interests: Array(21).fill('trà') }), 400)
const qaRes = await person({
  name: `QA Test ${RUN}`,
  birthday: '2000-02-29',
  email: 'QA.Test@Example.COM',
  address: '1 Lê Lợi, Quận 1, TP.HCM',
  deliveryArea: 'HCM',
})
expect('D5', 'a valid person (leap-day birthday) → 200', qaRes, 200)
const qa = qaRes.body
check('D7', 'email stored lower-case', qa?.email === 'qa.test@example.com', qa?.email)

const occ = (b) => call('khoi', 'POST', '/occasions', { type: 'other', title: 'QA', date: '2027-01-10', ...b })
expect('D9', 'reminderDaysBefore 61 → 400', await occ({ reminderDaysBefore: 61 }), 400)
expect('D9', 'unknown occasion type → 400', await occ({ type: 'xmas' }), 400)
expect('D9', 'title of 81 characters → 400', await occ({ title: 'x'.repeat(81) }), 400)
const o60 = await occ({ reminderDaysBefore: 60 })
expect('D9', 'reminderDaysBefore 60 → 200', o60, 200)
if (o60.body?.id) expect('D9', 'delete the occasion → 204', await call('khoi', 'DELETE', `/occasions/${o60.body.id}`), 204)
expect('D9', 'delete an unknown occasion → 404', await call('khoi', 'DELETE', '/occasions/nope'), 404)
expect('D10', 'polish without a draft → 400', await call('khoi', 'POST', '/cards/compose', { mode: 'polish', style: 'wishes', length: 'short', language: 'vi' }), 400)

// ---------------------------------------------------------------- 9.4.8 top-up (decision table + boundaries)
section('§9.4.8 top-up')
const topup = (who, amount, pin = PIN) => call(who, 'POST', '/wallet/topup', { amount, pin })
expect('D12', '9,999 → 400', await topup('khoi', 9_999), 400)
expect('D12', '2,000,001 → 400', await topup('khoi', 2_000_001), 400)
expect('D12', '15,000 (not a step of 10,000) → 400', await topup('khoi', 15_000), 400, 'bad_amount')
expect('D12', 'wrong PIN → 403', await topup('khoi', 10_000, '000001'), 403, 'wrong_pin')
{
  const before = await balance('khoi')
  expect('D12', '10,000 (minimum) → 200', await topup('khoi', 10_000), 200)
  check('D12', 'balance +10,000', (await balance('khoi')) === before + 10_000)
  const led = (await call('khoi', 'GET', '/ledger')).body
  check('M5', 'one topup ledger entry with the new balance', led[0]?.kind === 'topup' && led[0]?.amount === 10_000 && led[0]?.balanceAfter === before + 10_000)
  let bal = before + 10_000
  while (bal + 2_000_000 <= 20_000_000) {
    await topup('khoi', 2_000_000)
    bal += 2_000_000
  }
  const fill = 20_000_000 - bal
  if (fill >= 10_000) expect('D12', `exactly up to 20,000,000 (${fill}) → 200`, await topup('khoi', fill), 200)
  expect('D12', 'one more 10,000 over the balance cap → 409', await topup('khoi', 10_000), 409, 'balance_cap')
  check('I6', 'balance is exactly 20,000,000', (await balance('khoi')) === 20_000_000)
}

// ---------------------------------------------------------------- 9.4.4 promo codes
section('§9.4.4 promo codes')
const redeem = (who, code) => call(who, 'POST', '/vouchers/redeem', { code })
expect('D13', 'code of 21 characters → 400', await redeem('khoi', 'X'.repeat(21)), 400)
expect('V1', 'unknown code → 404', await redeem('khoi', `NOPE${RUN}`), 404, 'unknown_code')
const g50 = await redeem('khoi', 'giftie50')
expect('V1', 'code-only GIFTIE50 (lower-case) → 200', g50, 200)
check('V1', '… not public', g50.body?.alreadyPublic === false, JSON.stringify(g50.body).slice(0, 120))
expect('V1', 'the same code again → 409', await redeem('khoi', 'GIFTIE50'), 409, 'already_have')
const h10 = await redeem('khoi', 'HOA10')
expect('V1', 'a public offer’s code → 200', h10, 200)
check('V1', '… marked public', h10.body?.alreadyPublic === true)
{
  const w = (await call('khoi', 'GET', '/vouchers')).body
  check('V2', 'Wallet lists own, shop and Giftie vouchers', ['mine', 'shop', 'giftie'].every((s) => w.some((x) => x.source === s)))
  check('V2', 'usable ones come first', w.findIndex((x) => x.state !== 'usable') === -1 || w.slice(w.findIndex((x) => x.state !== 'usable')).every((x) => x.state !== 'usable'))
}

// ================================================================ test shop (9.1 P3–P5, 9.2 D18–D26)
section('Test shop: admin invite, owner portal, review')
const shopName = `QA Shop ${RUN}`
const inv = await call('lan', 'POST', '/admin/partners', { name: shopName, ownerEmail: 'hung', category: 'flowers', commissionPct: 10 })
expect('D26', 'admin invites a shop → 200 (invited)', inv, 200)
created.shopId = inv.body?.id
created.members.push('hung')
expect('D26', 'the same shop again → 409', await call('lan', 'POST', '/admin/partners', { name: shopName, ownerEmail: 'someone@example.com', category: 'flowers' }), 409, 'shop_exists')
expect('P5', 'an owner of another shop can’t be invited again', await call('lan', 'POST', '/admin/partners', { name: `${shopName} 2`, ownerEmail: 'hung', category: 'cakes' }), 409, 'member_elsewhere')
const pme = await call('hung', 'GET', '/partner/me')
expect('P4', 'owner opens the portal', pme, 200)
check('P4', 'the invited shop is now active', (await call('lan', 'GET', '/admin/partners')).body.find((p) => p.id === created.shopId)?.status === 'active')

const settings = (d) => call('hung', 'PUT', '/partner/settings', { printsCards: true, autoFulfil: false, delivery: { areas: ['HCM'], leadDays: 1, windows: [], ...d } })
expect('D22', 'window 10:00–09:00 → 400', await settings({ windows: [{ from: '10:00', to: '09:00', fee: 0 }] }), 400, 'bad_window')
expect('D22', 'leadDays 15 → 400', await settings({ leadDays: 15 }), 400)
expect('D22', 'fee 500,001 → 400', await settings({ windows: [{ from: '09:00', to: '11:00', fee: 500_001 }] }), 400)
expect('D22', 'valid settings → 200', await settings({}), 200)

const product = (b) => call('hung', 'POST', '/partner/products', { name: `Hoa QA ${RUN}`, category: 'flowers', description: 'Hoa test', price: 500_000, deliveryAreas: ['HCM'], stock: 5, ...b })
expect('D18', 'price 9,999 → 400', await product({ price: 9_999 }), 400)
expect('D18', 'an area the shop doesn’t serve → 400', await product({ deliveryAreas: ['DN'] }), 400, 'bad_area')
expect('D18', 'name of 81 characters → 400', await product({ name: 'x'.repeat(81) }), 400)
const prod = await product({})
expect('D18', 'valid product → 200, pending review', prod, 200)
created.products.push(prod.body?.id)
check('9.3.3', 'a new product is pending', prod.body?.status === 'pending')
const egiftRes = await product({ name: `E-gift QA ${RUN}`, category: 'egift', price: 200_000, deliveryAreas: [], stock: undefined })
created.products.push(egiftRes.body?.id)

const offer = (b) => call('hung', 'POST', '/partner/vouchers', { code: `QA${RUN}`, title: 'QA giảm 20k', type: 'fixed', value: 20_000, minSpend: 300_000, stackable: true, expiresAt: '2027-01-31T16:59:00Z', ...b })
expect('D19', 'code of 2 characters → 400', await offer({ code: 'AB' }), 400, 'bad_code')
expect('D19', 'code with a dash → 400', await offer({ code: 'HOA-10' }), 400, 'bad_code')
expect('D19', 'an existing code → 409', await offer({ code: 'HOA10' }), 409, 'code_taken')
expect('D20', 'percent 91 → 400', await offer({ type: 'percent', value: 91 }), 400, 'bad_value')
const off = await offer({ codeOnly: true })
expect('D21', 'code-only offer → 200', off, 200)
created.offers.push(off.body?.id)
check('D21', 'a code-only offer defaults to one use per person', off.body?.perUserLimit === 1)
expect('V1', 'a pending offer’s code is unknown to users', await redeem('khoi', `QA${RUN}`), 404, 'unknown_code')

expect('9.3.3', 'admin approves the product', await call('lan', 'POST', `/admin/review/product/${prod.body?.id}/approve`), 200)
await call('lan', 'POST', `/admin/review/product/${egiftRes.body?.id}/approve`)
expect('9.3.3', 'admin approves the offer', await call('lan', 'POST', `/admin/review/voucher/${off.body?.id}/approve`), 200)
expect('9.3.3', 'pausing a live offer', await call('hung', 'PATCH', `/partner/vouchers/${off.body?.id}`, { action: 'pause' }), 200)
expect('9.3.3', 'pausing it again → 409', await call('hung', 'PATCH', `/partner/vouchers/${off.body?.id}`, { action: 'pause' }), 409, 'bad_status')
expect('V1', 'a paused offer’s code → 409', await redeem('khoi', `QA${RUN}`), 409, 'code_paused')
await call('hung', 'PATCH', `/partner/vouchers/${off.body?.id}`, { action: 'resume' })
expect('V1', 'resumed code-only offer → redeemed', await redeem('khoi', `QA${RUN}`), 200)

// Staff and owner rights (P5)
expect('P5', 'owner adds khoi as staff', await call('hung', 'POST', '/partner/members', { email: 'khoi' }), 200)
created.members.push('khoi')
expect('P5', 'staff can’t change settings', await call('khoi', 'PUT', '/partner/settings', { delivery: { areas: ['HCM'] } }), 403, 'owner_only')
expect('P5', 'staff can’t withdraw', await call('khoi', 'POST', '/partner/payouts/withdraw'), 403, 'owner_only')
expect('P5', 'staff reads the queue', await call('khoi', 'GET', '/partner/orders'), 200)
expect('P5', 'the owner can’t be removed', await call('hung', 'DELETE', '/partner/members/hung'), 409, 'owner')
expect('P5', 'owner removes the staff member', await call('hung', 'DELETE', '/partner/members/khoi'), 200)
created.members = created.members.filter((m) => m !== 'khoi')
expect('P5', 'removed staff loses access', await call('khoi', 'GET', '/partner/orders'), 403, 'forbidden')

// ================================================================ Shop tab: quote, eligibility (9.4.5), D16–D17
section('§9.4.5 delivery eligibility, D16–D17 shop quote and checkout')
const pid = prod.body?.id
const shopVisible = await eventually(async () => (await call('khoi', 'GET', `/shop/${created.shopId}`)).status === 200)
check('9.4.5', 'the approved shop and product reach users within 90 s', shopVisible)
const quote = (b) => call('khoi', 'POST', '/shop/quote', { items: [{ productId: pid }], recipientId: qa?.id, ...b })
// The shop page and the quote read the catalog through separate caches: wait until the product itself quotes
// (2/12 run: the shop was visible but the next quotes still said unknown_product)
await eventually(async () => (await quote({})).status === 200)
expect('D16', 'no items → 404', await call('khoi', 'POST', '/shop/quote', { items: [] }), 404, 'unknown_product')
expect('D16', 'quantity 4 → 400', await quote({ items: [{ productId: pid, quantity: 4 }] }), 400)
expect('D16', 'quantity 3 → 200', await quote({ items: [{ productId: pid, quantity: 3 }] }), 200)
expect('9.4.5', 'two shops in one cart → 409', await quote({ items: [{ productId: pid }, { productId: 'p-tea-set' }] }), 409, 'mixed_shops')
const q1 = (await quote({})).body
check('9.4.5', 'a parcel to HCM is deliverable with slots', q1?.physical && q1?.deliverable && q1?.slots?.length > 0, JSON.stringify(q1).slice(0, 160))
const qHN = (await quote({ address: '12 Tràng Tiền, Hoàn Kiếm, Hà Nội' })).body
check('9.4.5', 'a parcel to Hà Nội (not served by the shop) is not deliverable', qHN?.deliverable === false && qHN?.area === 'HN')
const qE = (await call('khoi', 'POST', '/shop/quote', { items: [{ productId: egiftRes.body?.id }] })).body
check('9.4.5', 'an e-gift needs no slot and no shipping', qE?.physical === false && qE?.slots?.length === 0)
const mine = () => call('khoi', 'GET', '/vouchers').then((r) => r.body.find((x) => x.code === `QA${RUN}`))
const usable = await eventually(async () => { const v = await mine(); return v?.state === 'usable' && v?.redeemed }, 30_000)
check('V3', 'the redeemed code-only voucher is usable in the Wallet', usable, usable ? '' : JSON.stringify(await mine()))
check('V3', 'the best voucher is applied to the quote', q1?.lines?.some((l) => l.amount < 0 && /Voucher/.test(l.label)), JSON.stringify(q1?.lines))

// Lead time: a shop needing 2 days' notice refuses tomorrow's slot, even sent directly
await settings({ leadDays: 2 })
await sleep(61_000) // the shop cache in other containers
const q2 = (await quote({})).body
check('9.4.5', 'with 2 days’ notice, tomorrow isn’t offered', q2?.slots?.length && q2.slots.every((s) => s.date > q1.slots[0].date), JSON.stringify(q2?.slots?.map((x) => x.date)))
const tomorrow = q1.slots[0].slotId
const lead = await call('khoi', 'POST', '/shop/checkout', { items: [{ productId: pid }], recipientId: qa?.id, slotId: tomorrow })
expect('9.4.5', 'checkout with a slot inside the notice → refused', lead, 409, 'cannot_order')
await settings({ leadDays: 1 })
await sleep(61_000) // the shop cache in other containers

expect('D17', 'card message of 1001 characters → 400', await call('khoi', 'POST', '/shop/checkout', { items: [{ productId: pid }], recipientId: qa?.id, slotId: tomorrow, cardMessage: 'x'.repeat(1001) }), 400)

// ================================================================ 9.3.1 order state machine, 9.4.1, 9.4.9, 9.4.6
section('§9.3.1 order states, §9.4.1 payment, §9.4.9 shop actions, §9.4.6 refunds')
const slotOf = (i) => q1.slots[i % q1.slots.length].slotId
async function newOrder(i, extra = {}) {
  const r = await call('khoi', 'POST', '/shop/checkout', { items: [{ productId: pid }], recipientId: qa?.id, slotId: slotOf(i), cardMessage: `Chúc mừng ${i}`, ...extra })
  return r.body?.orderId
}
const act = (id, action, b = {}) => call('hung', 'POST', `/partner/orders/khoi/${id}/${action}`, b)
const order = async (id) => (await call('khoi', 'GET', `/orders/${id}`)).body

// A: pending → cancelled; nothing else moves it
const a = await newOrder(0)
check('O1', 'checkout creates a pending order', (await order(a))?.status === 'pending_approval')
expect('O1', 'the shop can’t accept a pending order', await act(a, 'accept'), 409, 'bad_status')
expect('O1', 'cancel a pending order', await call('khoi', 'POST', `/orders/${a}/cancel`), 200)
expect('O1', 'cancel again → 409', await call('khoi', 'POST', `/orders/${a}/cancel`), 409, 'not_pending')
expect('O1', 'pay a cancelled order → 409', await call('khoi', 'POST', `/orders/${a}/approve`, { pin: PIN }), 409, 'not_pending')

// B: caps decision table on a pending order
const b = await newOrder(1)
const total = (await order(b)).total
const caps = (await call('khoi', 'GET', '/me')).body
await call('khoi', 'PATCH', '/me', { txnCap: total - 1 })
expect('9.4.1', 'over the per-payment cap → 409', await call('khoi', 'POST', `/orders/${b}/approve`, { pin: PIN }), 409, 'over_txn_cap')
await call('khoi', 'PATCH', '/me', { txnCap: caps.txnCap, pin: PIN })
await call('khoi', 'PATCH', '/me', { monthlyCap: caps.monthSpent + total - 1 })
expect('9.4.1', 'over the monthly cap → 409', await call('khoi', 'POST', `/orders/${b}/approve`, { pin: PIN }), 409, 'over_monthly_cap')
await call('khoi', 'PATCH', '/me', { monthlyCap: caps.monthlyCap, pin: PIN })
expect('9.4.1', 'wrong PIN → 403', await call('khoi', 'POST', `/orders/${b}/approve`, { pin: '000001' }), 403, 'wrong_pin')
const bal0 = await balance('khoi')
const paid = await call('khoi', 'POST', `/orders/${b}/approve`, { pin: PIN })
expect('9.4.1', 'right PIN within the caps → 200', paid, 200)
check('O3', 'a manual shop’s order waits at paid with an acceptance deadline', paid.body?.status === 'paid' && !!paid.body?.acceptBy)
check('M4', 'the wallet is debited the total', (await balance('khoi')) === bal0 - total)
expect('O1', 'pay twice → 409', await call('khoi', 'POST', `/orders/${b}/approve`, { pin: PIN }), 409, 'not_pending')
expect('9.4.9', '“out” before accepting → 409', await act(b, 'out'), 409, 'bad_status')
expect('9.4.9', 'accept', await act(b, 'accept'), 200)
expect('9.4.9', 'accept twice → 409', await act(b, 'accept'), 409, 'bad_status')
const cardId = (await order(b))?.card?.id
if (cardId) expect('D11', 'the card can be edited before delivery', await call('khoi', 'PATCH', `/cards/${cardId}`, { message: 'Chúc mừng sinh nhật!' }), 200)
expect('9.4.9', 'out for delivery', await act(b, 'out'), 200)
expect('9.4.9', 'failed (with a reason)', await act(b, 'failed', { reason: 'Không có ai ở nhà' }), 200)
check('O4', 'the failure is in the history with its reason', (await order(b))?.statusHistory?.some((h) => h.status === 'failed' && h.note === 'Không có ai ở nhà'))
expect('9.4.10', 'a person with a failed delivery can’t be deleted', await call('khoi', 'DELETE', `/recipients/${qa?.id}`), 409, 'person_busy')
expect('9.3.1', 'reschedule to a slot that isn’t offered → 409', await call('khoi', 'POST', `/orders/${b}/reschedule`, { slotId: 'slot-2099-01-01-0900' }), 409, 'slot_unavailable')
const slots = (await call('khoi', 'GET', `/orders/${b}/slots`)).body
expect('9.3.1', 'reschedule (failed → scheduled)', await call('khoi', 'POST', `/orders/${b}/reschedule`, { slotId: slots?.at?.(-1)?.slotId ?? 'none' }), 200)
expect('9.3.1', 'user refund only from failed → 409 now', await call('khoi', 'POST', `/orders/${b}/refund`), 409, 'bad_status')
await act(b, 'out')
expect('9.4.9', 'delivered', await act(b, 'delivered', { note: 'Đã nhận' }), 200)
const bd = await order(b)
check('9.4.7', 'delivered settles the shop: share + commission = paid + Giftie discounts', bd?.settled && bd.settled.shopNet + bd.settled.commission === bd.total + (bd.voucherDiscounts ?? []).filter((d) => d.funder === 'giftie').reduce((s, d) => s + d.amount, 0), JSON.stringify(bd?.settled))
{
  const pay = (await call('hung', 'GET', '/partner/payouts')).body
  check('9.4.11', 'the delivered order’s money is held, nothing is available yet', pay.held === bd.settled.shopNet && pay.available === 0 && !!pay.nextRelease, JSON.stringify({ held: pay.held, available: pay.available, next: pay.nextRelease }))
  check('9.4.11', 'released 7 days after delivery', Math.round((Date.parse(pay.nextRelease) - Date.parse(bd.settled.at)) / 86_400_000) === 7, pay.nextRelease)
  expect('9.4.11', 'withdrawing held money → 409', await call('hung', 'POST', '/partner/payouts/withdraw'), 409, 'nothing_to_withdraw')
}
if (cardId) expect('D11', 'the card is locked after delivery', await call('khoi', 'PATCH', `/cards/${cardId}`, { message: 'Sửa sau khi giao' }), 409, 'card_locked')
expect('D24', 'a shop refund needs a reason', await act(b, 'refund', { amount: 100_000 }), 400, 'reason_required')
const bal1 = await balance('khoi')
expect('9.4.6', 'shop refunds 100,000 of a delivered order', await act(b, 'refund', { amount: 100_000, reason: 'Hoa bị dập' }), 200)
const bp = await order(b)
const shopPart = Math.round((bd.settled.shopNet * 100_000) / bd.total)
check('O2', 'a partial refund keeps the status', bp.status === 'delivered')
check('R1', `the shop pays its proportional share (${shopPart})`, bp.refundedAmount === 100_000 && bp.refundedByShop === shopPart, `${bp.refundedAmount}/${bp.refundedByShop}`)
check('M4', 'the user gets 100,000 back', (await balance('khoi')) === bal1 + 100_000)
const ledgerShop = (await call('hung', 'GET', '/partner/payouts')).body
check('R1', 'the shop ledger shows the refund and its part', ledgerShop.ledger.some((l) => l.kind === 'refund' && l.refundOf === 100_000 && l.amount === -shopPart))
check('9.4.11', 'a refund of a held order comes out of its held money', ledgerShop.held === bd.settled.shopNet - shopPart && ledgerShop.available === 0, JSON.stringify({ held: ledgerShop.held, available: ledgerShop.available }))
expect('9.4.6', 'admin refunds the rest, Giftie pays', await call('lan', 'POST', '/admin/refunds', { userId: 'khoi', orderId: b, reason: 'Thiện chí', payer: 'giftie' }), 200)
const bf = await order(b)
check('O2', 'fully refunded → refunded', bf.status === 'refunded' && bf.refundedAmount === bf.total)
check('R1', 'Giftie paid: the shop gave nothing more', bf.refundedByShop === shopPart)
expect('R3', 'refunding again → 409', await call('lan', 'POST', '/admin/refunds', { userId: 'khoi', orderId: b, reason: 'x' }), 409, 'not_refundable')

// C: shop rejects a paid order → full refund from the held money
const c = await newOrder(2)
await call('khoi', 'POST', `/orders/${c}/approve`, { pin: PIN })
const bal2 = await balance('khoi')
expect('9.4.9', 'shop rejects a paid order', await act(c, 'reject', { reason: 'Hết hoa' }), 200)
const cr = await order(c)
check('9.4.6', 'reject → refunded in full, nothing from the shop', cr.status === 'refunded' && cr.refundedAmount === cr.total && !cr.refundedByShop)
check('M4', 'the wallet gets the total back', (await balance('khoi')) === bal2 + cr.total)
expect('9.4.9', 'reject a refunded order → 409', await act(c, 'reject'), 409, 'bad_status')

// D: admin refunds an order that is out for delivery (O1: out_for_delivery → refunded)
const d = await newOrder(3)
await call('khoi', 'POST', `/orders/${d}/approve`, { pin: PIN })
await act(d, 'accept')
await act(d, 'out')
expect('O1', 'admin refunds an order out for delivery', await call('lan', 'POST', '/admin/refunds', { userId: 'khoi', orderId: d, reason: 'Khách huỷ' }), 200)
check('R4', 'logged as paid from the held money', (await call('lan', 'GET', '/admin/audit')).body.some((e) => e.action === 'order.refund.held' && e.target === `khoi/${d}`))
expect('O1', 'delivering a refunded order → 409', await act(d, 'delivered'), 409, 'bad_status')

// E: user refunds a failed delivery; the voucher use comes back (9.4.3)
const e = await newOrder(4)
await call('khoi', 'POST', `/orders/${e}/approve`, { pin: PIN })
await act(e, 'accept')
await act(e, 'failed', { reason: 'Sai địa chỉ' })
expect('9.4.6', 'user takes a refund of a failed delivery', await call('khoi', 'POST', `/orders/${e}/refund`), 200)
check('R4', 'the user’s refund is in the audit log', (await call('lan', 'GET', '/admin/audit')).body.some((x) => x.actorRole === 'user' && x.action === 'order.refund' && x.target === `khoi/${e}`))
expect('9.4.10', 'after everything is finished, the person can be deleted', await call('khoi', 'DELETE', `/recipients/${qa?.id}`), 204)

// ================================================================ P2, P3: suspend a shop, disable an account
section('§9.1 P2–P3 suspension and disabling')
expect('P3', 'admin suspends the test shop', await call('lan', 'PATCH', `/admin/partners/${created.shopId}`, { status: 'suspended', reason: 'QA' }), 200)
expect('P3', 'a suspended shop can’t add products', await product({ name: 'Blocked' }), 403, 'shop_suspended')
expect('P3', 'a suspended shop still reads its orders', await call('hung', 'GET', '/partner/orders'), 200)
check('P3', 'its shop page disappears for users within 90 s', await eventually(async () => (await call('khoi', 'GET', `/shop/${created.shopId}`)).status === 404))
expect('P3', 'admin reactivates it', await call('lan', 'PATCH', `/admin/partners/${created.shopId}`, { status: 'active' }), 200)
expect('P2', 'admin can’t disable themselves', await call('lan', 'POST', '/admin/accounts/lan/disable', {}), 409, 'self')
expect('P2', 'admin disables hung', await call('lan', 'POST', '/admin/accounts/hung/disable', { reason: 'QA' }), 200)
expect('P2', 'a disabled account gets 403 everywhere', await call('hung', 'GET', '/me'), 403, 'account_disabled')
expect('P2', 'admin enables hung', await call('lan', 'POST', '/admin/accounts/hung/enable', {}), 200)
expect('P2', 'the account works again', await call('hung', 'GET', '/me'), 200)

// ================================================================ 9.3.5 PIN guard, redeem throttle (on hung, reset after)
section('§9.3.5 PIN lockout, §9.4.4 wrong-code limit')
let last
for (let i = 1; i <= 5; i++) last = await topup('hung', 10_000, '000001')
expect('9.3.5', 'the 5th wrong PIN locks', last, 429, 'pin_locked')
expect('9.3.5', 'even the right PIN is refused while locked', await topup('hung', 10_000), 429, 'pin_locked')
expect('9.3.5', 'reset demo data clears the lock', await call('hung', 'POST', '/demo/reset'), 200)
expect('9.3.5', 'the right PIN works again', await topup('hung', 10_000), 200)
for (let i = 1; i <= 10; i++) await redeem('hung', `WRONG${RUN}${i}`)
expect('V1', 'the 11th wrong code in an hour → 429', await redeem('hung', `WRONG${RUN}X`), 429, 'too_many_tries')

// ================================================================ funds (9.3.2, D14–D15)
section('§9.3.2 group funds, D14–D15')
{
  const funds = (await call('lan', 'GET', '/funds')).body
  const open = funds.find((f) => f.status === 'collecting' && f.approvalAt)
  expect('D15', 'approvedMaxPrice 9,999 → 400', await call('lan', 'POST', `/funds/${funds[0].id}/approve`, { pin: PIN, approvedMaxPrice: 9_999 }), 400)
  if (open) {
    const contribute = (b) => call(null, 'POST', `/public/funds/${open.publicSlug}/contribute`, { name: 'QA', amount: 10_000, ...b })
    expect('D14', 'contribution of 9,999 → 400', await contribute({ amount: 9_999 }), 400)
    expect('D14', 'name of 41 characters → 400', await contribute({ name: 'x'.repeat(41) }), 400)
    expect('D14', 'the organizer’s name → 409', await contribute({ name: open.organizerName }), 409, 'name_taken')
    expect('D14', 'a valid contribution (anonymous) → 200', await contribute({ name: `QA ${RUN}` }), 200)
  }
  const done = funds.find((f) => !['collecting', 'extended'].includes(f.status))
  if (done) expect('F1', 'a finished fund takes no contribution', await call(null, 'POST', `/public/funds/${done.publicSlug}/contribute`, { name: 'QA', amount: 10_000 }), 409)
  const notMissed = funds.find((f) => f.status !== 'deadline_missed')
  if (notMissed) expect('F3', 'deadline action on a fund that hasn’t missed → 409', await call('lan', 'POST', `/funds/${notMissed.id}/deadline-action`, { action: 'refund' }), 409, 'not_missed')
}

finish()
