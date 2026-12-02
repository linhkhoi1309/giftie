// Shared contracts between the PWA and the Lambdas (PLAN.md task J1.1). Both sides import from here.
// Status: proposed 27/11 — Khôi + Bảo review in the first hour of Day 1, then treat changes as breaking.
//
// Conventions
// - Money: integer VND. Dates: ISO 8601 strings ("2026-11-28" for dates, full timestamps for times).
// - Times the user sees use their shifted clock (UserProfile.timeOffsetDays, PLAN.md §4.4); the server does the shifting.
// - IDs are opaque strings. Public links use `publicSlug`, never the internal id.
// - Auth: every non-public request sends `Authorization: Bearer <Cognito access token>`.

// =====================================================================================
// Agent (Function URL VITE_AGENT_URL, POST, response streamed as newline-delimited JSON)
// =====================================================================================

export interface AgentContext {
  recipientId?: string
  occasionId?: string
  fundId?: string
}

export interface AgentRequest {
  conversationId?: string // omit to start a new conversation
  message: string
  context?: AgentContext
}

// One JSON object per line. The stream always ends with `done` or `error`.
export type AgentEvent =
  | {
      type: 'step'
      stepId: string
      tool: string
      label: string // plain words: "Searching partner shops"
      status: 'running' | 'done' | 'error'
      ms?: number
      // Trace panel (K3.1), sent with the done/error event; the same text is saved as AgentTrace (B1.8)
      input?: string // "budget ≤ 500k · tags: tea, orchid"
      output?: string // "12 matches → top 3"
      guardrail?: boolean // a safety check (caps, approval, catalog-text filter), listed under "Safety checks"
    }
  | { type: 'message'; text: string }
  | { type: 'ui'; block: UiBlock }
  | { type: 'masked'; text: string } // the user's message with secrets hidden (S2), to replace what the screen shows
  | { type: 'done'; conversationId: string }
  | { type: 'error'; message: string; retryable: boolean; code?: 'throttled' | 'rate_limited' | 'model_error' | 'internal' | 'account_disabled' }

// ---------- UI blocks (DESIGN.md §4.3 chat components) ----------

export interface GiftOption {
  productId: string
  name: string
  merchant: string
  price: number
  imageUrl: string
  why: string // one line, e.g. "Mẹ thích trà sen"
  eGift?: boolean // delivered as a code, not a parcel
  category?: ProductCategory // picks the card art while the catalog has no photos
}

export interface PriceLine {
  label: string
  amount: number // negative for discounts
  voucherId?: string
}

export interface DeliverySlot {
  slotId: string
  date: string
  from: string // "09:00"
  to: string // "11:00"
  fee: number
}

export interface CardOption {
  message: string
  style: CardStyle
  verseChecked?: boolean // true = passed the lục bát / verse checker (shows the "verse checked" badge)
}

interface BlockBase {
  blockId: string
  suggestions?: string[] // max 3 quick replies, sent back as the next message
}

export type UiBlock =
  | (BlockBase & { kind: 'gift_options'; options: GiftOption[] })
  | (BlockBase & { kind: 'price_breakdown'; lines: PriceLine[]; total: number; saved: number })
  | (BlockBase & {
      kind: 'card_preview'
      cardId: string
      templateId: string
      message: string
      style: CardStyle
      options?: CardOption[]
      recipientId?: string // lets the Card studio load memories and the kinship term
      occasionType?: OccasionType // picks the studio's background set
      title?: string // studio header, e.g. "Thiệp cho Mẹ · Sinh nhật"
    })
  | (BlockBase & { kind: 'slot_picker'; slots: DeliverySlot[] })
  | (BlockBase & { kind: 'approval'; orderId: string; summary: string; total: number; withinCap: boolean; capReason?: string })
  | (BlockBase & { kind: 'status'; orderId: string; status: OrderStatus; cardUrl?: string })
  | (BlockBase & { kind: 'group_fund'; fundId: string; title: string; collected: number; target: number; shareUrl: string; deadline: string })
  | (BlockBase & { kind: 'warning'; level: 'info' | 'warn' | 'block'; title: string; detail: string })

// =====================================================================================
// Shared enums
// =====================================================================================

export type Language = 'vi' | 'en'
export type Persona = 'solo' | 'organizer' | 'budget'

export type CardMode = 'own' | 'polish' | 'ai'
export type CardStyle = 'wishes' | 'luc_bat' | 'verse_4' | 'verse_5' | 'cau_doi' | 'funny' | 'formal' | 'romantic'
export type CardLanguage = 'vi' | 'en' | 'both'
export type CardLength = 'short' | 'medium'
export type CardRefine = 'shorter' | 'funnier' | 'add_name' | 'fix_spelling'

// Card studio "Generate 3 options" / refine chips (DESIGN.md §4.4). Same writer as the agent's compose_card tool.
export interface ComposeCardRequest {
  recipientId?: string
  occasionType?: OccasionType
  mode: CardMode
  style: CardStyle
  length: CardLength
  language: CardLanguage
  draft?: string // polish: the user's draft; refine: the message to change
  memories?: string[] // "Include a memory" chips (memory texts)
  refine?: CardRefine
}

export type OccasionType = 'birthday' | 'anniversary' | 'women_day' | 'teacher_day' | 'tet' | 'wedding' | 'farewell' | 'thank_you' | 'other'

export type OrderType = 'gift' | 'transfer' | 'group'
// paid → scheduled (the shop accepted) → out_for_delivery → delivered; failed → scheduled again or refunded
// (docs/PARTNERS.md §3.4). An e-gift goes paid → delivered at once.
export type OrderStatus =
  | 'pending_approval'
  | 'paid'
  | 'scheduled'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed'
  | 'refunded'
  | 'cancelled'

export type LedgerKind = 'gift_payment' | 'transfer' | 'contribution' | 'auto_buy' | 'refund' | 'topup'

export type FundStatus = 'collecting' | 'reached' | 'ordered' | 'deadline_missed' | 'extended' | 'downgraded' | 'refunded'
export type DeadlineAction = 'extend' | 'downgrade' | 'refund'

export type ProductCategory = 'flowers' | 'cakes' | 'tea_coffee' | 'plants' | 'cosmetics' | 'gadgets' | 'experiences' | 'egift' | 'fashion' | 'toys'

// =====================================================================================
// Data model (PLAN.md §5). These are the API shapes; DynamoDB keys (pk/sk/gsi1*) stay inside the backend.
// =====================================================================================

export interface UserProfile {
  id: string
  name: string
  persona: Persona
  language: Language
  walletBalance: number
  txnCap: number
  monthlyCap: number
  monthSpent: number // derived: gift/transfer/contribution spend in the current (shifted) month
  monthlyGiftBudget: number
  timeOffsetDays: number
  today: string // the user's shifted date, so the UI never computes it
  toneSamples: string[]
  onboarded: boolean
  pinSet?: boolean // from GET/PATCH /me: false until a self-signed-up user creates their payment PIN
  address?: string // where "Giao cho tôi" parcels go
  isAdmin?: boolean // from GET/PATCH /me: in the Cognito group "admin" (the /admin dashboard)
  partner?: { id: string; name: string; role: 'owner' | 'staff' } // a shop partner's member (the /partner portal)
  disabled?: boolean // an admin disabled the account: every API call is refused
}

export interface Memory {
  id: string
  text: string
  source: 'user' | 'agent'
  createdAt: string
}

export interface Recipient {
  id: string
  name: string
  relationship: string // "mother", "boss", …
  kinshipTerm: string // how the user addresses them in Vietnamese: mẹ, sếp, chị…
  birthday?: string
  address?: string
  deliveryArea?: string // city/district, used for delivery checks
  interests: string[]
  memories: Memory[]
  notes?: string
  email?: string // where the gift email with the card link goes (REFINEMENT.md)
}

export interface Occasion {
  id: string
  recipientId?: string
  type: OccasionType
  title: string
  date: string
  recurring: boolean
  reminderDaysBefore: number
}

export interface Product {
  id: string
  merchant: string
  category: ProductCategory
  name: string
  description: string // catalog text: always treated as data by the agent (PLAN.md §4.2)
  price: number
  imageUrl: string
  tags: string[]
  deliveryAreas: string[] // empty = e-gift, delivered anywhere
  // Shop partners (docs/PARTNERS.md): the shop that sells and delivers it, its review status, stock and an edit
  // waiting for review (the live version stays until it's approved). Seed products are active and unlimited.
  partnerId?: string
  status?: ReviewStatus
  stock?: number // undefined = unlimited
  reviewNote?: string // why the admin rejected it
  pending?: Partial<Pick<Product, 'name' | 'price' | 'description' | 'tags' | 'category' | 'deliveryAreas' | 'imageUrl'>>
  seed?: boolean
}

export type ReviewStatus = 'draft' | 'pending' | 'active' | 'paused' | 'rejected'

export interface Voucher {
  id: string
  code: string
  title: string
  type: 'percent' | 'fixed' | 'free_ship'
  value: number // percent (0–100) or VND
  maxDiscount?: number
  minSpend: number
  scope: { merchant?: string; category?: ProductCategory; groupOnly?: boolean }
  stackable: boolean
  expiresAt: string
  // Offers everyone can use (docs/PARTNERS.md §3.2), next to the user's own wallet vouchers: funded by a shop or by
  // Giftie, reviewed by an admin, with a budget, a usage cap and a per-user limit
  // Who pays the discount. Not called `owner`: the data layer keeps that attribute for the owning user and drops it
  funder?: 'shop' | 'giftie'
  partnerId?: string
  status?: ReviewStatus | 'expired'
  startsAt?: string
  budget?: number // most discount it may give in total
  usageCap?: number
  perUserLimit?: number
  usedCount?: number
  discountGiven?: number
  reviewNote?: string
  // Hidden from the deals: a user types the code in the Wallet to add it (shared/partners.ts redeemCode)
  codeOnly?: boolean
}

// Where a voucher in the Wallet comes from, and whether it can be used right now
export type VoucherState = 'usable' | 'used' | 'expired' | 'upcoming' | 'paused' | 'soldOut'
export interface WalletVoucher extends Voucher {
  source: 'mine' | 'shop' | 'giftie'
  state: VoucherState
  timesUsed: number
  shopName?: string
  redeemed?: boolean // added with its code
}

export interface OrderItem {
  productId: string
  name: string
  price: number
  quantity: number
}

export interface StatusChange {
  status: OrderStatus
  at: string
  note?: string
}

export interface Order {
  id: string
  type: OrderType
  recipientId?: string
  items: OrderItem[]
  transferAmount?: number
  voucherIds: string[]
  subtotal: number
  discount: number
  shipping: number
  total: number
  status: OrderStatus
  statusHistory: StatusChange[]
  deliverySlot?: DeliverySlot
  cardId?: string
  groupFundId?: string
  employeeIds?: string[] // P2 bulk order (B4.10): one e-gift code per employee, one approval for all
  createdAt: string
  email?: GiftEmail // the email to the recipient after payment
  recipientName?: string // kept when the person is deleted, so the history still says who it was for
  // Where a parcel goes: the recipient's address, or the sender's to hand it over in person (REFINEMENT.md)
  delivery?: { to: 'recipient' | 'sender'; name: string; address: string }
  // The shop that fulfils it (one shop per order, docs/PARTNERS.md §9.3) and how it went
  partnerId?: string
  partnerName?: string
  autoFulfil?: boolean // the demo courier moves it on a timer; false = the shop updates it in the partner portal
  acceptBy?: string // a paid parcel not accepted by then is refunded
  failReason?: string
  deliveredNote?: string
  printCard?: boolean // the shop prints the card into the parcel
  cardPrintedAt?: string
  voucherDiscounts?: { voucherId: string; amount: number; funder: 'shop' | 'giftie'; free_ship: boolean }[]
  settled?: { shopNet: number; commission: number; at: string }
  refundedAmount?: number
  refundedByShop?: number // the part of refundedAmount the shop gave back from its wallet (src/lib/refund.ts)
}

// ---------- shop partners (docs/PARTNERS.md) ----------

export type PartnerStatus = 'invited' | 'active' | 'suspended'

export interface DeliveryWindow {
  from: string // "09:00"
  to: string
  fee: number
}

export interface DeliverySettings {
  areas: string[] // HCM / HN / DN …; empty = e-gifts only
  windows: DeliveryWindow[]
  leadDays: number // earliest delivery: today + leadDays (at least 1)
  capacityPerWindow?: number
}

export interface Partner {
  id: string
  name: string // also the products' merchant
  category: ProductCategory
  ownerEmail: string
  status: PartnerStatus
  commissionPct?: number // overrides the category rate
  printsCards: boolean
  autoFulfil: boolean // demo: accept and deliver on a timer, no one at the portal
  delivery: DeliverySettings
  balance: number // the shop's simulated wallet (§9.6)
  createdAt: string
}

export interface PartnerMember {
  userId: string // Cognito username = the email they signed up with
  partnerId: string
  role: 'owner' | 'staff'
  addedAt: string
}

export interface PartnerLedgerEntry {
  id: string
  kind: 'sale' | 'refund' | 'payout'
  amount: number // + in, − out
  balanceAfter: number
  orderId?: string
  commission?: number
  refundOf?: number // a refund: what the customer got back (amount is the shop's part of it)
  availableAt?: string // a sale: when it can be withdrawn (the payout holding period, SPEC §9.4.11)
  note?: string
  createdAt: string
}

// A shop's wallet as the payouts page shows it: what can be withdrawn now, and what is still held for refunds
export interface ShopPayouts {
  balance: number
  available: number // balance − held; may be below 0 after a refund larger than what was released
  held: number
  holdDays: number
  nextRelease?: string // when the next held sale becomes available
  ledger: PartnerLedgerEntry[]
}

export interface Redemption {
  id: string
  voucherId: string
  code: string
  orderId: string
  userId: string
  discount: number
  at: string
}

export interface AuditEntry {
  id: string
  actorId: string
  actorRole: 'admin' | 'partner' | 'user'
  partnerId?: string
  action: string
  target: string
  reason?: string
  at: string
}

// An order in a shop's queue: the order plus whose it is
export type ShopOrder = Order & {
  owner: string
  recipientName?: string
  recipientPhone?: string
  card?: Pick<Card, 'message' | 'publicSlug' | 'templateId' | 'style' | 'fromNames'>
}

// The Shop tab (manual buying): a shop as users see it, and a quote for a cart
export interface ShopSummary {
  id: string
  name: string
  category: ProductCategory
  areas: string[]
  printsCards: boolean
  leadDays: number
  productCount: number
  minPrice: number
  categories: ProductCategory[]
  deals: string[] // titles of the shop's own vouchers the user can use
}

export interface ShopQuote {
  lines: PriceLine[]
  total: number
  saved: number
  physical: boolean // needs delivery (else an e-gift)
  slots: DeliverySlot[]
  area?: string // where it would be delivered
  deliverable: boolean
  shopAreas: string[]
}

export interface ShopCheckout {
  items: { productId: string; quantity?: number }[]
  recipientId: string
  slotId?: string
  deliverTo?: 'recipient' | 'sender'
  address?: string
  cardMessage?: string
  occasionType?: OccasionType
}

export interface PartnerOverview {
  partner: Partner
  role: PartnerMember['role']
  stats: { orders30d: number; acceptRate: number; onTimeRate: number; failed7d: number; sales30d: number; waiting: number }
}

// The gift email after payment (REFINEMENT.md): sent by the email API, failed, or never configured (the app then
// offers "Send by email" from the sender's own mail app)
export interface GiftEmail {
  to: string
  status: 'sent' | 'failed' | 'not_configured'
  at: string
}

export interface Card {
  id: string
  orderId?: string
  templateId: string // id from src/assets/card-templates/templates.json, or an AI background id
  message: string
  style: CardStyle
  mode: CardMode
  language: CardLanguage
  fromNames: string[]
  publicSlug: string
}

export interface GroupFund {
  id: string
  organizerName: string
  title: string
  recipientId?: string
  giftPlan: { summary: string; items: OrderItem[] }
  targetAmount: number
  collected: number
  approvedMaxPrice: number
  approvalAt: string
  status: FundStatus
  deadline: string
  deadlineAction?: DeadlineAction
  orderId?: string
  publicSlug: string
  // Created without a member list (REFINEMENT.md): anyone with the link joins under their own name
  openJoin?: boolean
  suggestedShare?: number // what the contribute page suggests per person
}

export interface Contribution {
  id: string
  fundId: string
  name: string
  amount: number
  status: 'paid' | 'unpaid' | 'refunded'
  simulated: boolean
  remindedAt?: string
  wish?: string // P2 combined group card
  paidAt?: string
  refundedAmount?: number // what came back: their share of the surplus after auto-buy, or everything on a refund
}

export interface GroupFeedItem {
  id: string
  fundId: string
  kind: 'created' | 'paid' | 'reminded' | 'reached' | 'ordered' | 'refunded' | 'deadline_missed' | 'extended' | 'downgraded'
  text: string
  createdAt: string
}

export interface LedgerEntry {
  id: string
  kind: LedgerKind
  amount: number // + money in, − money out
  balanceAfter: number
  orderId?: string
  fundId?: string
  note?: string
  createdAt: string
}

export interface Notification {
  id: string
  type: 'reminder' | 'group' | 'delivery' | 'payment' | 'system'
  title: string
  body: string
  link: string // in-app route, e.g. "/agent?occasionId=…"
  read: boolean
  createdAt: string
}

export interface AgentTrace {
  id: string
  conversationId: string
  step: number
  tool: string
  inputSummary: string
  outputSummary: string
  ms: number
  guardrail?: boolean
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  text?: string
  blocks?: UiBlock[]
  createdAt: string
}

export interface Conversation {
  id: string
  title: string
  messages: ChatMessage[]
  updatedAt: string
}

export interface Employee {
  // P2 B2B dashboard
  id: string
  name: string
  department: string
  birthday: string
  address: string
  policyBudget: number
}

// =====================================================================================
// REST API (Function URL VITE_API_URL). Key = "METHOD /path"; :params are path segments.
// =====================================================================================

export interface ApiError {
  error: string // machine code: not_found, unauthorized, over_txn_cap, over_monthly_cap, wrong_pin, insufficient_balance, …
  message: string // human text in the user's language
}

export interface PublicCard {
  card: Card
  fromName: string
  recipientName: string
  transferAmount?: number // P2 card + money transfer
  occasionType?: OccasionType
}

export interface PublicFund {
  fund: Pick<GroupFund, 'title' | 'organizerName' | 'targetAmount' | 'collected' | 'status' | 'deadline' | 'publicSlug'>
  recipientName: string
  contributions: Pick<Contribution, 'name' | 'amount' | 'status'>[]
  suggestedAmount: number
  openJoin?: boolean
}

export interface FundDetail {
  fund: GroupFund
  contributions: Contribution[]
  feed: GroupFeedItem[]
}

// Home budget widget (K4.3) and the agent's get_budget_insight tool (B4.4) share this: occasions in the next
// 30 days × typical spend for that relationship, against monthlyGiftBudget.
// Admin dashboard (GET /admin/overview, view only): every account, read on request
export interface AdminUserRow {
  userId: string
  name: string
  demo: boolean
  wallet: number
  monthSpent: number
  orders: number
  funds: number
  openedAt?: string // the opening top-up of a self-signed-up account
  lastActive?: string // latest chat
  disabled?: boolean // an admin turned the account off (docs/PARTNERS.md §2)
}

export interface AdminOrderRow
  extends Pick<Order, 'id' | 'type' | 'items' | 'transferAmount' | 'employeeIds' | 'total' | 'status' | 'createdAt'> {
  userId: string
  recipientName?: string
}

export interface AdminOverview {
  generatedAt: string
  truncated: boolean // more accounts than one request reads
  users: { total: number; demo: number; selfSignedUp: number; new7d: number; active7d: number; rows: AdminUserRow[] }
  money: { walletTotal: number; paidToday: number; paid7d: number; refunds7d: number }
  orders: { total: number; byStatus: Record<string, number>; byType: Record<string, number>; recent: AdminOrderRow[] }
  funds: { total: number; byStatus: Record<string, number>; collected: number; open: number; dueIn3Days: number }
  agent: {
    conversations7d: number
    chatUsers7d: number
    toolSteps: number
    guardrailSteps: number
    avgToolMs: number
    topTools: { tool: string; count: number }[]
  }
  moneyCheck: { accounts: number; problems: string[] }
}

export interface ProductInput {
  name: string
  category: ProductCategory
  description: string
  price: number
  imageUrl?: string
  tags: string[]
  deliveryAreas: string[] // [] = e-gift
  stock?: number | null // null = unlimited
}

export interface OfferInput {
  code: string
  title: string
  type: Voucher['type']
  value: number
  maxDiscount?: number
  minSpend: number
  category?: ProductCategory
  stackable: boolean
  startsAt?: string
  expiresAt: string
  budget?: number
  usageCap?: number
  perUserLimit?: number
  codeOnly?: boolean
}

export interface BudgetInsight {
  windowDays: number
  budget: number // monthlyGiftBudget
  spent: number // gift spend this (shifted) month so far
  projected: number // sum of estimates for the upcoming occasions
  occasions: { occasionId?: string; title: string; date: string; estimate: number }[]
  heaviest?: { title: string; date: string; estimate: number }
}

export interface ApiRoutes {
  // --- public (no token) ---
  'GET /health': { req: void; res: { ok: boolean; table?: string; time: string } }
  'GET /public/cards/:slug': { req: void; res: PublicCard }
  'GET /public/funds/:slug': { req: void; res: PublicFund }
  'POST /public/funds/:slug/contribute': { req: { name: string; amount: number; wish?: string }; res: PublicFund }
  'POST /momo/ipn': { req: unknown; res: void } // MoMo sandbox callback, signature-verified (PLAN.md §4.3)

  // --- profile, wallet, ledger ---
  'GET /me': { req: void; res: UserProfile }
  // Raising txnCap or monthlyCap needs `pin` (403 wrong_pin); lowering them, the gift budget and language don't
  'PATCH /me': {
    req: Partial<Pick<UserProfile, 'name' | 'address' | 'language' | 'txnCap' | 'monthlyCap' | 'monthlyGiftBudget' | 'onboarded'>> & {
      pin?: string
    }
    res: UserProfile
  }
  // Create the payment PIN (no currentPin needed the first time), or change it (403 wrong_pin, 400 invalid_pin)
  'POST /me/pin': { req: { pin: string; currentPin?: string }; res: UserProfile }
  'GET /ledger': { req: void; res: LedgerEntry[] }
  'GET /vouchers': { req: void; res: WalletVoucher[] }
  'POST /vouchers/redeem': { req: { code: string }; res: { voucher: WalletVoucher; alreadyPublic: boolean } }
  'POST /wallet/topup': { req: { amount: number; pin: string }; res: UserProfile } // demo top-up, PIN-confirmed

  // --- people & occasions ---
  'GET /recipients': { req: void; res: Recipient[] }
  'POST /recipients': { req: Omit<Recipient, 'id' | 'memories'> & { memories?: string[] }; res: Recipient }
  'GET /recipients/:id': { req: void; res: Recipient & { occasions: Occasion[]; orders: Order[] } }
  'PATCH /recipients/:id': { req: Partial<Omit<Recipient, 'id' | 'memories'>>; res: Recipient }
  'DELETE /recipients/:id/memories/:memoryId': { req: void; res: Recipient } // P2 privacy screen
  // The person, their occasions, reminders and memories; past orders stay. 409 person_busy while a gift for them is
  // waiting for the PIN, on its way, or in an open group fund
  'DELETE /recipients/:id': { req: void; res: void }
  'GET /occasions': { req: void; res: Occasion[] } // ?from=&to= (shifted dates)
  'GET /insights/budget': { req: void; res: BudgetInsight }
  'POST /occasions': { req: Omit<Occasion, 'id'>; res: Occasion }
  'DELETE /occasions/:id': { req: void; res: void }

  // --- orders, payment, cards ---
  'GET /orders': { req: void; res: Order[] }
  'GET /orders/:id': { req: void; res: Order & { card?: Card } }
  // Re-checks PIN, caps, balance and the price server-side (backend/shared/orders.ts). Errors (ApiError.error):
  // wrong_pin (403), not_pending, over_txn_cap, over_monthly_cap, insufficient_funds, price_changed,
  // slot_unavailable (409), busy (503), pin_locked (429: 5 wrong PINs in a row lock every PIN check for 5
  // minutes, also on PATCH /me). Paid parcels come back `scheduled`, e-gifts `delivered`.
  // The demo PIN is in src/shared/demo-accounts.json.
  'POST /orders/:id/approve': { req: { pin: string }; res: Order & { card?: Card } }
  'POST /orders/:id/cancel': { req: void; res: Order }
  'PATCH /cards/:id': { req: Partial<Pick<Card, 'message' | 'templateId' | 'style' | 'mode' | 'language'>>; res: Card }
  'POST /cards/compose': { req: ComposeCardRequest; res: { options: CardOption[] } } // 3 options (1 for fix_spelling)

  // --- group gifting (P1) ---
  'GET /funds': { req: void; res: GroupFund[] }
  'GET /funds/:id': { req: void; res: FundDetail }
  'POST /funds/:id/approve': { req: { pin: string; approvedMaxPrice: number }; res: GroupFund } // organizer pre-approval
  'POST /funds/:id/remind': { req: void; res: FundDetail }
  'POST /funds/:id/simulate': { req: void; res: FundDetail } // demo: unpaid members pay over ~10 s
  'POST /funds/:id/expire': { req: void; res: FundDetail } // demo: deadline passes now
  'POST /funds/:id/deadline-action': { req: { action: DeadlineAction; newDeadline?: string }; res: FundDetail }

  // --- inbox, agent history ---
  'GET /notifications': { req: void; res: Notification[] }
  'POST /notifications/:id/read': { req: void; res: void }
  'GET /conversations': { req: void; res: Pick<Conversation, 'id' | 'title' | 'updatedAt'>[] }
  'GET /conversations/:id': { req: void; res: Conversation & { traces: AgentTrace[] } }

  // --- demo tools (P1) ---
  'POST /demo/time': { req: { action: 'jump_next_occasion' | 'plus_day' | 'reset' }; res: UserProfile }
  'POST /demo/reset': { req: void; res: UserProfile }

  // --- P2 ---
  // `text`: the whole pasted message, so urgency / OTP requests around the link count too
  'GET /admin/overview': { req: void; res: AdminOverview } // 403 forbidden unless the caller is in the admin group
  // ---------- admin: shops, accounts, review, refunds, audit (docs/PARTNERS.md §4) ----------
  'GET /admin/partners': { req: void; res: Partner[] }
  'POST /admin/partners': {
    req: { name: string; category: ProductCategory; ownerEmail: string; commissionPct?: number }
    res: Partner
  }
  'PATCH /admin/partners/:id': {
    req: Partial<Pick<Partner, 'status' | 'commissionPct' | 'printsCards' | 'autoFulfil'>> & { reason?: string }
    res: Partner
  }
  'POST /admin/accounts/:userId/disable': { req: { reason?: string }; res: { userId: string; disabled: boolean } }
  'POST /admin/accounts/:userId/enable': { req: { reason?: string }; res: { userId: string; disabled: boolean } }
  'GET /admin/review': { req: void; res: { products: Product[]; vouchers: Voucher[]; partners: Partner[] } }
  'POST /admin/review/:kind/:id/approve': { req: void; res: { ok: true } }
  'POST /admin/review/:kind/:id/reject': { req: { reason: string }; res: { ok: true } }
  'GET /admin/vouchers': { req: void; res: Voucher[] } // Giftie-funded offers
  'POST /admin/vouchers': { req: OfferInput; res: Voucher }
  'PATCH /admin/vouchers/:id': { req: Partial<OfferInput> & { status?: 'active' | 'paused' }; res: Voucher }
  'GET /admin/disputes': { req: void; res: ShopOrder[] } // failed deliveries, and delivered orders a user may dispute
  'POST /admin/refunds': { req: { userId: string; orderId: string; amount?: number; reason: string; payer?: 'shop' | 'giftie' }; res: Order }
  'GET /admin/audit': { req: void; res: AuditEntry[] }
  // ---------- shop partner portal (member of the shop; docs/PARTNERS.md §3) ----------
  'GET /partner/me': { req: void; res: PartnerOverview }
  'GET /partner/products': { req: void; res: Product[] }
  'POST /partner/products': { req: ProductInput; res: Product }
  'PATCH /partner/products/:id': { req: Partial<ProductInput> & { action?: 'submit' | 'pause' | 'resume' }; res: Product }
  'GET /partner/vouchers': { req: void; res: Voucher[] }
  'POST /partner/vouchers': { req: OfferInput; res: Voucher }
  'PATCH /partner/vouchers/:id': { req: Partial<OfferInput> & { action?: 'submit' | 'pause' | 'resume' }; res: Voucher }
  'GET /partner/redemptions': { req: void; res: Redemption[] }
  'GET /partner/orders': { req: void; res: ShopOrder[] }
  'POST /partner/orders/:owner/:id/:action': { req: { reason?: string; note?: string; amount?: number }; res: ShopOrder }
  'GET /partner/settings': { req: void; res: Partner }
  'PUT /partner/settings': { req: Pick<Partner, 'printsCards' | 'autoFulfil' | 'delivery'>; res: Partner }
  'GET /partner/payouts': { req: void; res: ShopPayouts }
  'POST /partner/payouts/withdraw': { req: void; res: ShopPayouts }
  'GET /partner/members': { req: void; res: PartnerMember[] }
  'POST /partner/members': { req: { email: string }; res: PartnerMember[] }
  'DELETE /partner/members/:userId': { req: void; res: PartnerMember[] }
  // ---------- the user's side of a failed delivery (docs/PARTNERS.md §3.4) ----------
  'POST /orders/:id/reschedule': { req: { slotId: string }; res: Order }
  'POST /orders/:id/refund': { req: void; res: Order }
  'GET /orders/:id/slots': { req: void; res: DeliverySlot[] }

  // ---------- Shop tab: browse shops and buy without the assistant ----------
  'GET /shop': { req: void; res: { shops: ShopSummary[]; deals: WalletVoucher[]; products: (Product & { shopName: string })[] } }
  'GET /shop/:id': { req: void; res: { shop: ShopSummary; products: Product[]; offers: Voucher[] } }
  'POST /shop/quote': {
    req: Pick<ShopCheckout, 'items' | 'slotId' | 'deliverTo' | 'address'> & { recipientId?: string; date?: string }
    res: ShopQuote
  }
  'POST /shop/checkout': { req: ShopCheckout; res: { orderId: string } }
  'GET /team/employees': { req: void; res: Employee[] }
}

export type ApiRoute = keyof ApiRoutes
export type ApiRequest<R extends ApiRoute> = ApiRoutes[R]['req']
export type ApiResponse<R extends ApiRoute> = ApiRoutes[R]['res']
