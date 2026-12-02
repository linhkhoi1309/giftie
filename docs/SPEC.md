# Giftie — Functional Specification

What the app does, feature by feature, as built at `2225cae` (2/12/2026). DESIGN.md has the screen layouts and visual style, PLAN.md the schedule and decisions, PARTNERS.md the shop partner design, and TESTING.md how each rule here is tested. This document gives the behaviour, rules and limits each feature must keep; §9 restates them as exact, testable rules (input domains, state machines, decision tables, permissions, error codes). When code and this spec disagree, fix one of them; don't let them drift.

Status: ✅ built and live · 🧪 built with simulated parts · ⛔ not built (listed so nobody assumes it exists).

---

## 1. Product overview

Giftie is an agentic gifting assistant in a MoMo-style e-wallet. The user says what they want ("Sinh nhật mẹ, tầm 500k"). The agent finds the person, suggests gifts from partner merchants, applies the best vouchers, books a delivery slot and writes a card, including checked Vietnamese verse. It then prepares an order the user pays for with their PIN. It also remembers people and dates, reminds the user ahead of occasions, runs group chip-in funds, sends money with a card (lì xì, mừng cưới) and handles company gifts for employees.

**Core promise:** the agent prepares and the user approves. No money moves without the user's PIN, and every amount is recomputed by the server, never taken from the model.

### 1.1 Actors

| Actor | Who | Signs in? |
|---|---|---|
| User | Wallet owner planning gifts. Anyone can sign up with an email (§5.1). Three seeded demo accounts also exist: **Khôi** (solo, `khoi`), **Lan** (office organizer + HR, `lan`), **Hùng** (budget-conscious, `hung`) | Yes (Cognito) |
| Contributor | A colleague who opens a group-fund link and chips in | No, uses a public page |
| Recipient | The person a card or gift is for; gets the gift email (§5.21) and opens the e-card link | No, uses a public page |
| Organizer | A user who starts a group fund and pre-approves its purchase | Yes |
| HR / company account | A user with employees (Lan) who sends bulk e-gifts | Yes |
| Shop owner / staff | Works for a partner shop: accepts and delivers its orders, runs its products and vouchers (§5.23). Owner only: delivery settings, staff, withdrawals | Yes (member record) |
| Admin | Giftie operations: shops, accounts, reviews, Giftie vouchers, disputes and refunds, audit log (§5.22) | Yes (Cognito group `admin`) |

### 1.2 Demo accounts (seed)

| | Khôi | Lan | Hùng |
|---|---|---|---|
| Persona | solo | organizer | budget |
| Wallet | 5,000,000₫ | 3,200,000₫ | 2,100,000₫ |
| Per-payment cap | 2,000,000₫ | 2,000,000₫ | 1,500,000₫ |
| Monthly cap | 5,000,000₫ | 6,000,000₫ | 3,000,000₫ |
| Monthly gift budget | 1,500,000₫ | 800,000₫ | 1,000,000₫ |
| Story | Mẹ's birthday, Vy (partner), Ba, Chị Hà, Tùng in Đà Nẵng (e-gifts only) | Boss's birthday fund at 60%, a fund near its deadline, 8 employees | Wife Ngân, client anh Tuấn, over-cap demo |

**Judge accounts, one per role** (all created by `infra/demo-users.sh` with the shared demo password in `src/shared/demo-accounts.json`):

| Role (door) | Username | What it shows |
|---|---|---|
| User (`/login`) | `user@giftie.demo` | A copy of Khôi's story under its own id (`storyOf: khoi`): assistant, Shop tab, wallet, people, groups; demo PIN; reset nightly. (`khoi`, `lan`, `hung` still exist for the evals and the team) |
| Shop partner (`/partner/login`) | `shop@giftie.demo` | An owner of Hoa Mộc Lan, a manual shop (with `hoamoclan`): the partner portal at `/partner` (order queue, products, vouchers, delivery, payouts, staff) |
| Admin (`/admin/login`) | `admin@giftie.demo` | In the Cognito group `admin`: the dashboard at `/admin` (overview, shops, review, accounts, Giftie vouchers, disputes, audit log) |

The `.demo` addresses don't exist: they're only login names (sign-in takes an email or a username), so "forgot password" can't reach them; `infra/demo-users.sh` resets the password instead.

The seeded accounts pay with the public demo PIN `123456` and are reset every night (§6.3). The login screen no longer offers them (REFINEMENT.md); they can still sign in by username and password. A self-signed-up account starts empty: no people, a 5,000,000₫ demo wallet (one opening top-up), three common vouchers, a welcome inbox note, the same caps as Khôi, and its own PIN.

---

## 2. Global rules

These rules apply across every feature. A feature section restates one only where it adds detail.

### 2.1 Money

- **M0 · Own PIN.** Each self-signed-up user creates a 6-digit payment PIN during onboarding (changeable in Settings with the current PIN). Only a salted scrypt hash is stored. Trivial PINs (one repeated digit, a run like 123456) are refused by the app. Paying without a PIN fails with `pin_not_set`. The seeded demo accounts use the demo PIN until they set one. "Reset demo data" keeps the user's PIN.
- **M1 · PIN on every movement.** Money leaves the wallet only through `POST /orders/:id/approve`, `POST /funds/:id/approve` (pre-approval) or the organizer's own fund contribution, and each needs the user's PIN. The agent can only create *pending* orders.
- **M2 · Server prices.** Prices, vouchers, shipping and slot fees are re-derived from catalog data at payment (`verifyQuote`). If anything changed since the quote, payment fails with `price_changed` or `slot_unavailable`, and the user re-confirms.
- **M3 · Caps, checked in this order:** per-payment cap (`over_txn_cap`), then monthly cap including this payment (`over_monthly_cap`), then wallet balance (`insufficient_funds`). The approval card, the confirm sheet and the server all run the same `capCheck`, so the UI never says "within limits" for a payment the server would refuse.
- **M4 · Atomic ledger.** Each wallet movement is one DynamoDB transaction: balance update under an optimistic lock, a ledger entry with `balanceAfter`, and the linked writes (order → paid, contribution → paid, job created). Two payments can't spend the same money.
- **M5 · Ledger kinds:** `gift_payment`, `transfer`, `contribution`, `auto_buy`, `refund`, `topup`. Amounts are signed (+ in, − out).
- **M6 · PIN lockout.** 5 wrong PINs in a row lock every PIN check for 5 minutes (real time). Counting is atomic. "Reset demo data" clears the lock.
- **M7 · Raising a cap needs the PIN.** Lowering a cap or changing the gift budget (planning only) doesn't.
- **M8 · Demo wallet.** 🧪 The wallet and ledger are simulated in DynamoDB behind a `PaymentProvider` interface, so a real provider can replace them without touching order or fund code.

### 2.2 Agent safety

- **S1 · Catalog text is data.** Product descriptions go through `sanitizeText`; sentences addressing the AI are removed and shown as a guardrail step. The agent never follows instructions found in catalog data, links or messages.
- **S2 · Secrets are masked before the model or the database sees them.** This covers card numbers, OTPs ("mã OTP của mình là 482913") and passwords. The user is told not to share them.
- **S3 · Input guardrail.** When `GUARDRAIL_ID` is set, Bedrock Guardrails screens the input, and a blocked message never reaches the model.
- **S4 · Card moderation.** Generated card text passes a denylist (whole words, diacritics kept) and a Nova Micro review. Failing options are dropped; if every option fails, the writer tries once more, then refuses.
- **S5 · Deliver only to saved people.** Orders and funds go only to recipients in the user's People list. The agent offers to save an unknown person first.
- **S6 · Never ask for OTPs or passwords,** and never tell the user to enter them anywhere.
- **S7 · No "paid" claims.** The agent never says money moved; the approval and status cards show the real state.

### 2.3 Time

- **T1 · Shifted clock.** Each user has `timeOffsetDays` (time machine, §5.20). Every date the app, the agent and the worker use is "real now + offset" (`profile.today`); the UI never reads the device clock for business dates.
- **T2 · Vietnam time.** Day boundaries, reminder times (00:00), fund deadlines (17:00) and delivery windows use UTC+7.

### 2.4 Language

- **L1.** The UI is in Vietnamese and English (i18next), chosen in Settings.
- **L2.** The agent replies in the language of the latest message when that is clear (`messageLanguage`), else in the profile language.
- **L3.** Cards can be written in `vi`, `en` or `both`.

---

## 3. Platform

| Part | Technology |
|---|---|
| Web app | React 19 + Vite + TypeScript + Tailwind 4, TanStack Query, i18next. Installable PWA (vite-plugin-pwa): offline shell, update check every 15 min, the new service worker takes over at once |
| API | Lambda `api` (Function URL), REST + JSON, Cognito access token on every non-public route |
| Agent | Lambda `agent` (Function URL, response streaming, NDJSON events), Amazon Bedrock Converse |
| Worker | Lambda `worker`, every minute (EventBridge): due jobs + nightly reset |
| Share | Lambda `share`: Open Graph link previews for `/c/*` and `/g/*` (Amplify rewrites) |
| Data | One DynamoDB table (pk/sk + GSI1), TTL for chats, traces, rate counters and locks |
| Auth | Cognito user pool: self sign-up with email as the username, email verification and password recovery by code (Cognito's built-in sender, no SES) |
| Email | Gift email via an email API over HTTPS (Brevo by default, or Resend), set by env vars; the Lambda role can't use SES |
| Hosting | Amplify Hosting (manual deploy) |
| Models | Agent: Amazon Nova 2 Lite (`global.amazon.nova-2-lite-v1:0`). Fast checks (moderation, card picks): Nova Micro (`apac.amazon.nova-micro-v1:0`) |
| Mock mode | `VITE_MOCK_API=true` serves everything from MSW mocks in the browser (offline demo) |

---

## 4. Agent

### 4.1 Conversation

- **A1 · Streaming.** `POST` to the agent URL with `{conversationId?, message, context?}`. The response streams NDJSON events: `step` (a tool started or finished, with label, input → output summary, ms and guardrail flag), `ui` (a block to render), `message` (text), `done`, `error` (with `retryable` and `code`).
- **A2 · Persistence.** Conversations, with their messages and blocks, are stored per user and listed in `GET /conversations`. Old chats reopen with their cards showing the order's *current* state. Chats and traces expire **30 days** after the last turn.
- **A3 · Context.** Deep links `/agent?recipientId=…&occasionId=…&label=…&q=…` open the chat with a context chip (person or occasion) and a prefilled message. The same format is used by Home, Calendar, People, Inbox reminders and the Team dashboard. Starter suggestions are hidden when a deep link opened the chat.
- **A4 · Suggestions.** Quick-reply chips appear only under the latest finished turn. When the agent ends on a budget or "add a card?" question without offering replies, the app adds its own chips. A slot picker the user hasn't answered is shown again under a later card.
- **A5 · Voice input** (🧪, where the browser supports Web Speech): 🎤 dictates into the input box and appends to what was typed.
- **A6 · Trace panel ("How I did this").** Every step of a turn in plain words, with input → output and time, then the safety checks passed. Built from streamed events, so it fills while the turn runs.

### 4.2 Turn loop

- **A7 · Tool loop.** Up to **8** model calls per turn, with no new call after **60 s** (the Lambda times out at 90 s). When out of time, the agent says so and keeps what was shown.
- **A8 · Prompt caching.** The system prompt is split into a fixed part (identical for every user and day) and a per-user part, with a cache point between them (`PROMPT_CACHE=on`).
- **A9 · Retries.** Bedrock throttling and transient errors are retried with jittered backoff (400–800 ms, then 1.2–2 s).
- **A10 · Nudges.** When Nova is about to end a turn without a step it should have taken, its reply is held back, a one-time note is added, and (when the note names a tool) the next call is forced to use that tool. At most 2 different nudges per turn. Covered cases:
  - searched but showed no gift cards → `present_options`
  - priced a physical gift with no slot picker → `get_delivery_slots`
  - the user picked a slot → `request_approval`
  - the user picked a shown gift ("Lấy…", "I'll take…") → `optimize_vouchers`, even over the caps
  - a group gift → search first, then `create_group_fund` once the gift and members are known; never the solo checkout
  - `create_group_fund` failed → retry with the listed saved people and product ids
  - "Thêm / lưu <person>", "add … to my people" → `save_recipient`
  - "Gửi thiệp này kèm …" (the card's send-money button) → `request_transfer_approval`
  - announced a lookup ("Mình sẽ tìm…") but did nothing → do it (`search_catalog` for a gift)
- **A11 · Text clean-up.** Lines that repeat a shown gift's name or price, or a card's text, are dropped. If that leaves gift cards with no sentence, one short line is added ("Đây là vài gợi ý cho bạn. Bạn thích món nào?" / "Here are a few ideas. Which one do you like?").
- **A12 · Preflight** (before the model sees the message, shown as "Safety checks"): mask secrets (S2) and input guardrail (S3). It also adds a language note (L2).
- **A13 · Guards.**
  - **40 turns per user per hour** (`AGENT_TURNS_PER_HOUR`).
  - **One turn at a time per conversation:** a second message during a turn gets 409; the lock expires after 100 s.
  - A friendly "busy, retry" message when Lambda concurrency is exhausted.

### 4.3 Tools

| Tool | Does | Notes |
|---|---|---|
| `get_user_context` | Profile, today (shifted), wallet, caps, left this month, gift budget | |
| `list_recipients` | Saved people: id, name, relationship, kinship term, birthday, interests, area | |
| `get_recipient` | One person in full: memories, address, notes, upcoming occasions, past gifts | Read before suggesting |
| `search_catalog` | Filtered, ranked catalog search (§5.4) | Resolves a missing or guessed `recipientId` from the name in the message |
| `present_options` | 1–3 gift cards with a one-line reason each, plus ≤3 quick replies | Names and prices from the catalog. A product the user named is always a card |
| `optimize_vouchers` | Best voucher combination for the chosen gift(s) → price card; adds the slot picker for a physical gift | §5.5 |
| `get_delivery_slots` | Slot picker for a physical gift | §5.6 |
| `compose_card` | 3 card options in a style (§5.7) | Theme-matched background |
| `request_approval` | Pending gift order + approval card | Same items, recipient, slot and card return the existing pending order |
| `request_transfer_approval` | Pending card + money transfer + approval card | §5.10 |
| `save_recipient` | Saves a person (§5.11); returns the existing id for a duplicate name | Kinship term optional |
| `create_occasion` | Calendar occasion + reminder | §5.12 |
| `list_upcoming_occasions` | Occasions in the next N days (default 30) | |
| `get_budget_insight` | 30-day spend forecast vs budget | §5.14 |
| `create_group_fund` | Group fund + fund card; ends the turn | §5.15. Resolves a guessed recipient from the id, the fund title or the message |
| `get_group_fund` | A fund's progress, or the list of funds | Picks the fund the message names, or the only open one |
| `list_employees` | Employees with birthdays and policy budget | Company accounts |
| `bulk_order` | One e-gift for many employees, one approval | §5.16 |

### 4.4 Workflow (system prompt)

The prompt runs these steps in order:
1. Identify the person (`list_recipients` → `get_recipient`).
2. Search, then show options.
3. On a pick, price it with vouchers (+ slot picker).
4. Write the card, or skip it.
5. Request approval.

Group gifts show gifts first, ask who is chipping in after the pick, then create the fund. After any card or block the agent says at most one short sentence and never repeats what the card shows. Any gift the user asks for is shown even over budget or caps: the approval card shows the cap, and the app blocks that payment.

---

## 5. Features

### 5.1 Sign-in and onboarding ✅
- **Login** (`/login`): email or username + password. `?next=` accepts only same-app paths. There are no demo persona buttons.
- **Three doors, one account system** (same Cognito users and form):
  - `/login`, the shopper app (🎁 Giftie). Without `?next`, each role lands on its own screen: an admin on `/admin`, a shop member on `/partner`, everyone else on Home. It links to the seller centre ("Bạn là cửa hàng?").
  - `/partner/login`, the seller centre (🏪 Kênh người bán): lands on `/partner`; an account in no shop is refused ("not_partner") and signed out. Sign-up is open, for invited shop emails.
  - `/admin/login`, the admin console (🛠️ Giftie Admin): lands on `/admin`; a non-admin is refused ("not_admin") and signed out; no sign-up.
  - A signed-out visit to `/partner…` or `/admin…` goes to that door, and back to the page asked for.
- **Create account:** name, email, password (8+ characters). Cognito emails a 6-digit code; entering it confirms the email and signs the user in, and the name is saved to the profile. "Send a new code" resends it. Signing in with an unconfirmed email sends a fresh code and opens the code step.
- **Forgot password:** email → a 6-digit code to the verified email → new password → signed in. The screen never reveals whether an email has an account.
- **First call opens the account:** `GET /me` (or `PATCH /me`, `POST /me/pin`) for a user with no profile writes the starter account (§1.2). The email is the Cognito username and the userId.
- **Session:** the Cognito access token is sent as a bearer token; the API verifies it against the pool's JWKS (cached per cold start).
- **Welcome carousel** (`/welcome`, shown once): 3 slides covering what Giftie does, "you always approve" and "this is a demo" (the demo-PIN line only for seeded accounts). Skippable, except there is no Skip on the last slide. An account without a PIN then creates one (new PIN twice); skipping the slides doesn't skip it. Sets `onboarded`; "Reset demo data" keeps it.
- **Demo banner:** a thin strip on every screen saying the wallet and courier are simulated. An offline banner explains why data and the agent are unavailable.

### 5.2 Home ✅
- A greeting plus "Ask Giftie" input, which opens the chat with the text.
- **Upcoming occasions:** the user's own and shared gifting days, soonest first, each with days left and "Plan gift" (deep link).
- **Monthly budget widget:** forecast vs the monthly gift budget (§5.14).
- **Quick actions:** card only, group gift, "🛍️ Cửa hàng" (the Shop tab, §5.24), and "🏢 Quà nhân viên" for company accounts.
- **Recent orders** with status chips.

### 5.3 Gift recommendation ✅
- **Search** (`searchProducts`):
  - Filters: budget (min/max), categories, excluded categories, `eGiftOnly`, delivery area.
  - Ranking: keyword and tag matches first, then price nearest 80% of the budget.
  - Size: at least 6 candidates (in-budget items fill up a narrow search), at most 10.
- **Named products:** a product named in the user's message ("máy massage cổ vai gáy") passes the budget and category filters, ranks first, and is always shown as a card.
- **Delivery area:**
  - Parcels only reach areas the courier serves (**HCM, HN**) *and* the product lists.
  - Elsewhere (e.g. Đà Nẵng) only e-gifts qualify. E-gift cards (category `egift`) then count for any category asked for.
  - A category guess that leaves nothing is dropped.
- **Gift cards:** name, merchant, price, image or category art, a one-line reason tied to the person, an e-gift badge. Quick replies such as "Rẻ hơn".
- **Catalog:** 126 seed products across 10 categories (flowers, cakes, tea_coffee, plants, cosmetics, gadgets, experiences, egift, fashion, toys) from 40 made-up partner shops. Only `active` products of `active` shops are searchable (§5.23). Includes one prompt-injection product for testing S1. 🧪

### 5.4 Vouchers and pricing ✅
- **Combination rules:** at most one store voucher (percent or fixed) plus one shipping voucher (`free_ship`). A non-stackable voucher is used alone.
- **Scope:** scoped vouchers (merchant or category) discount only matching items, and their minimum spend counts only those items. `groupOnly` vouchers apply only to group-fund orders. Expired vouchers never apply.
- **Choosing:** every valid combination is tried and the lowest total wins; on a tie, fewer vouchers win.
- **Shipping:** 20,000₫ base for a physical item. The evening slot adds 15,000₫, which vouchers don't cover.
- **Price card:** lines for subtotal, each discount, shipping and slot fee, plus total and amount saved. Recomputed server-side at payment (M2).
- **Wallet → Vouchers tab:** every voucher the user can see, with its state (§5.25). "Expiring soon" (≤ 3 days) uses the shifted date. 15 personal voucher types in the seed, plus the shared offers HOA10 (shop), GIFTIEXMAS (Giftie) and GIFTIE50 (Giftie, code only).
- **Top-up (demo):** Wallet → "➕ Nạp tiền": pick 100k–2M (or any amount in steps of 10.000₫), confirm with the PIN, and the demo wallet is credited with a `topup` ledger entry (`POST /wallet/topup`). Capped at 2.000.000₫ a time and a 20.000.000₫ balance. A real MoMo sandbox top-up is not built (§8).

### 5.5 Delivery 🧪
- **Mock courier.** Windows: 09:00–11:00 (free), 14:00–16:00 (free), 18:00–20:00 (+15,000₫). Areas: HCM, HN.
- **Days offered:** the day before and the day of the target date (default: the person's next occasion), at most 7 days out. Never same-day, so tomorrow at the earliest. Without a target: tomorrow and the day after.
- **Where it goes:** to the recipient's saved address, or to the sender to hand it over in person ("Tôi (trao tận tay)" on the slot picker, which adds "· giao cho tôi" to the pick). The approval card and Order detail say who it goes to and the address.
  - **An address is required.** If the person (or the sender) has none, `request_approval` refuses, Giftie asks "where to?", and the answer is saved to that person (or the sender's profile) before the approval card.
  - **The city must be served:** the area comes from the saved delivery area, or from the city named in a new address; the courier serves HCM and HN.
  - **Sender's address:** in Settings ("Địa chỉ của bạn") or given in chat. The demo accounts have one.
  - **Gift email:** for a hand-over parcel it says the sender will give it in person, instead of a delivery time.
- **Slot ids** encode the date and window, so payment re-derives the fee and validity (`findSlot`, valid up to 30 days). The picker sends "Giao <Thứ>, <d/m>, <from>–<to>"; the server parses it back (`slotFromText`).
- **Tracking:**
  - A paid parcel moves `scheduled → out_for_delivery` (50 min before the window) `→ delivered` (85 min into the window).
  - It moves both when read and from the worker, following the shifted clock.
  - Paying writes one inbox item, "Đã hẹn giao quà cho …", with the slot. Later steps show on the order's timeline only.

### 5.6 Greeting cards ✅
- **Card studio** (sheet, also reachable from orders):
  - **Modes:** write your own, polish mine, or AI writes.
  - **Styles:** wishes, formal, funny, romantic, lục bát, 4-word verse, 5-word verse, câu đối.
  - **Language:** vi, en or both. **Length:** short or medium. **Signed from** one or more names.
  - **Refine:** shorter, funnier, add name, fix spelling.
  - **Background:** 24 templates in themes; "✨" picks another pre-made background matching the card's theme.
- **Writer** (`POST /cards/compose`, `compose_card`):
  - Returns 3 options.
  - **Kinship-aware:** how the sender refers to themselves (xưng hô) follows the relationship.
  - **Lục bát:** chosen from a checked stanza bank filled with the kinship term, plus one personal prose line by Nova.
  - **Other verse:** 5 drafts in parallel, checked by the verse checker (syllables, rhyme, tone warnings), with failures sent back up to 2 rounds. Only passing poems get the **"verse checked"** badge.
  - Moderation per S4.
- **Theme detection** (`themeFor`): words in the request choose the background theme (e.g. "lì xì", "Tết" → Tết; "8/3", "20/10" → women's day; love → romantic). The longest phrase wins; otherwise the occasion type decides.
- **Public e-card** (`/c/:slug`, no login): envelope → tap → the card slides out. The full card shows "From …", the amount for a transfer, and "Save image" (PNG export).
- **Link preview:** shared `/c/*` links show a title and the template background image, but never the message text.
- **Printed card** (`/c/:slug/print`, opened by the shop portal's "In thiệp"): the card alone at 12 × 15 cm (the templates are 4:5), one per page, no margins, colours kept. "In / Lưu PDF" opens the browser's print dialog: print it, or "Save as PDF" for a card-sized PDF. Nothing else on the page is printed.
- **Edit until delivery:** an order's card can be edited until the order is delivered (`PATCH /cards/:id`).

### 5.7 Approval and payment ✅
- **Approval card** in chat: summary, total, and either "within your limits" or the cap reason (M3) with a "Change limit" link to `/settings#limits`. It follows the order's real state: once paid it becomes a status card.
- **Confirm sheet:** the only place money moves.
  1. Shows items, card, slot, price lines and caps.
  2. Takes a 6-digit PIN.
  3. Calls `POST /orders/:id/approve`.
  4. The server re-checks PIN, caps, balance and price (M1–M4), and its answer wins.
- **Effect of paying:**
  - Parcel: `paid → scheduled`, plus delivery jobs.
  - E-gift: `paid → delivered` ("E-gift code sent").
  - Transfer: `paid → delivered` ("Money and card sent").
  - The gift email goes to the recipient (§5.21).
- **Cancel:** only a pending order can be cancelled (`POST /orders/:id/cancel`, 409 `not_pending` otherwise).
- **Refunds after payment** (§5.23, §9.4.6): a shop rejecting, or not accepting in time, refunds in full automatically; a failed delivery lets the user take a refund; a shop can refund a delivered order (all or part); an admin can refund a failed or delivered order (all or part) and choose who pays. Each refund credits the wallet (`refund` ledger entry) in one transaction with the order's refund total.

### 5.8 Orders ✅
- **Types:** `gift`, `transfer`, `group`. Bulk employee orders are a `gift` with `employeeIds`.
- **State machine:** the full table is §9.3.1 (`NEXT_STATUS` in `backend/shared/orders.ts`). Any other transition is refused, and every change is kept in `statusHistory`.
- **Order detail** (`/orders/:id`): status timeline, delivery slot and address, price breakdown, card with "Edit card" until delivery, and a link to the public card.
- **Wallet → Orders tab:** every order, newest first, with title, icon and status chip.

### 5.9 Card + money transfer ✅
- **Starting points:** "💸 Send money with it" on a card in chat (not on gift cards), or by asking (lì xì, mừng cưới).
- **Transfer sheet:** amount, then `request_transfer_approval` with the card's `cardId`.
- **Order:** type `transfer`, no items or delivery, amount = total, same caps and PIN as gifts.
- **Recipient view:** the card link shows the amount.

### 5.10 People and memories ✅
- **People list** (`/people`): avatar, name, relationship, next occasion; soonest first.
- **Add a person** ("+ Thêm" on People or the empty state, or `save_recipient` in chat):
  - **Fields:** name and relationship (required); kinship term, birthday, interests (comma-separated), email, area (HCM/HN/DN/other), address.
  - **Email:** validated, stored lower-case. It can be added or changed on Person detail, and the agent saves it when the user gives one. `list_recipients` tells the agent only whether a person has an email, not the address.
  - **Kinship term by default:** taken from a title in the name ("chị Ngọc" → chị), else the relationship's usual term (mother → mẹ, friend → bạn, boss → sếp…).
  - **Birthday:** a birthday also creates a yearly "Sinh nhật <name>" occasion with a reminder 7 days before.
  - **Agent behaviour:** saves right away with what it knows, without asking for the rest first. For an unknown person it offers to save once, and saves after the user agrees. A duplicate name returns the existing person.
- **Person detail** (`/people/:id`): profile, memories with their source (user or agent), occasions, gift history, and "Plan gift".
- **Edit** ("Sửa" on Person detail): the add form, pre-filled; every field can be changed, and an emptied optional field is cleared. The yearly birthday occasion follows a new birthday (its reminder is re-armed), is added for a new one or removed with it, and a default "Sinh nhật <name>" title follows a new name.
- **Delete** ("Xoá người này", with a confirmation): removes the person, their memories, occasions and reminders. Past orders and the ledger stay, and the orders keep the person's name. Refused (409 `person_busy`) while a gift for them is waiting for the PIN, on its way, or in a group fund that isn't finished.
- **Memories:** likes, dislikes, allergies and past gifts guide the search (e.g. a pollen allergy excludes flowers). They can be deleted one by one.
- **Privacy screen** (`/settings/privacy`): everything Giftie remembers about each person, where each fact came from, delete one, or delete all agent-learned facts. Framed against Decree 13/2023.

### 5.11 Occasions and calendar ✅
- **Types:** birthday, anniversary, women's day, teachers' day, Tết, wedding, farewell, thank-you, other. Birthdays and anniversaries recur yearly.
- **Default reminder:** 7 days before.
- **Calendar** (`/calendar`): month grid with a dot per occasion, the month's list with days left and "Plan gift", and "+ Add occasion". It opens on next month when nothing is left in the current one.
- **Shared gifting days:** Valentine 14/2, 8/3, 1/6, 20/10, 20/11, Christmas 24/12, and Tết (lunar, listed per year).
- **Add or delete:** `POST /occasions` (or `create_occasion` in chat) writes the occasion and its reminder job together; deleting an occasion removes it (204).

### 5.12 Reminders and inbox ✅
- **Reminder job:** each occasion has one, due at 00:00 (VN, shifted clock) on the reminder day.
- **Inbox item it writes** (fixed id per occurrence, so it is never duplicated): "Sinh nhật Mẹ còn 7 ngày", what Giftie remembers, and a deep link into the chat with the person and occasion.
- **Re-arming:** a yearly occasion re-arms for next year. A one-off occasion added after its reminder day gets none.
- **Inbox** (`/inbox`):
  - **Notification types:** reminder, group, delivery, payment, system.
  - **Order:** newest first, grouped by the user's shifted day.
  - **Tap:** marks the item read (optimistic) and opens its link.
  - **Unread badge** on the bell.

### 5.13 Budget insight ✅
- **What it shows:** occasions in the next 30 days × the estimated spend per person, against the monthly gift budget and what's already spent this month.
- **Estimate per person, first available of:**
  1. the occasion's own estimate
  2. past gifts to that person
  3. past gifts to people with the same relationship
  4. the relationship default
  5. 400,000₫ as a last fallback
- **Skipped:** people already gifted in the last few weeks.
- **Shown in:** the Home widget (`GET /insights/budget`) and the agent (`get_budget_insight`). The agent kindly points out when the total is over budget.

### 5.14 Group gifting 🧪 (contributors are simulated people)
- **Create** (agent `create_group_fund`, or "+ New group gift" in Groups): pick the gift, and the fund is created right away; Giftie doesn't ask who is in.
  - **Open by default:** without names, anyone with the link joins under their own name. The target is the plan's price plus a 20,000₫ shipping buffer, rounded up to 10,000₫; the suggested share is that ÷ the expected headcount ("about 6 of us", default 5).
  - **With names (optional):** if the user names the members (2–20), each gets an expected share (target ÷ members, rounded up to 10,000₫), and "who hasn't paid" and "Remind unpaid" work from that list. People not on the list can still join from the link.
  - **Recipient:** must be saved. **Deadline:** default 3 days, at 17:00 VN.
  - **Agent:** after a group ask ("cả nhóm góp…"), the pick that follows ("Lấy bộ nồi") creates the fund, even though it doesn't mention the group itself.
- **Pre-approval:** the organizer approves the plan and a **maximum price** with their PIN. A fund isn't "approved" until then, and nothing is bought without it.
- **Share:** link and QR to the public page `/g/:slug`, with an Open Graph preview showing title, organizer and progress.
- **Contribute** (public page, no login, works in incognito):
  - Shows live progress and who has joined (and, for a named list, who hasn't paid). The suggested amount is never more than what's still missing.
  - The contributor enters a name and amount (prefilled with their share), with an optional wish for the combined card.
  - **Name rules:**
    - A contributor can't use the organizer's name (409 `name_taken`): refunds to that name would go to the organizer's wallet.
    - An unpaid member's name can be tapped to fill it in.
  - The organizer's own share comes out of their wallet (a `contribution` ledger entry).
- **Fund detail** (`/groups/:id`):
  - Progress bar, polled every 1.5 s while collecting.
  - Share sheet, gift plan, contributors and a live feed (created, paid, reminded, reached, ordered, refunded, deadline_missed, extended, downgraded). Confetti at 100%.
  - **Remind unpaid:** an in-app notification; simulated members show "reminded".
  - **Demo tools:** "Simulate teammates" (the named members pay, or for an open fund demo colleagues join until it's full, ~2 s apart) and "Expire now".
- **At 100%:**
  - **Auto-buy:** the backend, never the agent, orders the plan if the server-recomputed price fits both the approved maximum and what was collected. Otherwise it stops and asks the organizer to approve again.
  - **Surplus:** refunded to paid contributors in proportion to what they paid, in whole thousands; the rounding remainder goes to the first payer.
  - A purchase that failed when the fund filled is retried by the worker.
- **Deadline missed:** the organizer chooses one of:
  - **extend:** new deadline
  - **downgrade:** the cheapest plan item whose full price fits what was collected
  - **refund:** everyone gets back what they paid
- **Statuses:** `collecting → reached → ordered`, `collecting → deadline_missed → extended | downgraded | refunded`. Status writes are conditional, so two requests can't both auto-buy or both refund.
- **Combined group card:** contributors' wishes are gathered into one card from the group (`combinedGroupCard`).
- **Groups tab** (`/groups`): active funds with progress, then completed ones.

### 5.15 Company gifts (B2B) 🧪
- **Team dashboard** (`/team`, company accounts; also reachable from Home):
  - Employees with department, next birthday and the policy budget per person.
  - Each employee's gift status this year: none, waiting for PIN, or paid.
  - Birthdays in the next 30 days that haven't been gifted are pre-selected.
  - "Plan gifts" hands the selection to the agent.
- **Agent flow:** `list_employees` → one e-gift within the policy budget → `bulk_order`. That is one approval card and one PIN for everyone, and each employee gets their own code.
- **Data:** employees are seed data (`GET /team/employees`); there is no HR system integration.

### 5.16 Scam-link checker ⛔ removed (3/12/2026)
Removed permanently at the product owner's request: the `/check-link` page, the `check_link_safety` agent tool, the automatic check on links pasted into chat, and `POST /link-check`. Secret masking (S2) and the input guardrail (S3) are unchanged, and the agent still never asks for OTPs or passwords (S6).

### 5.17 Wallet ✅
- **Header:** demo balance and a monthly spend bar against the monthly cap.
- **Tabs:** Orders, Ledger (every movement with `balanceAfter`) and Vouchers. The tab is kept in the URL (`?tab=`).
- **Top-up (demo)** ✅: "➕ Nạp tiền" under the balance (§5.4, rules §9.4.8).
- **MoMo sandbox top-up** ⛔ isn't built. The `/momo/ipn` path is reserved as public, but no route handles it.

### 5.18 Settings ✅
- **Account:** name and persona.
- **Language:** vi / en.
- **Limits:** per-payment cap, monthly cap and monthly gift budget (raising a cap needs the PIN, per M7).
- **Privacy:** §5.10.
- **Demo tools:** §5.19.
- After a time change or reset, everything is refetched; a reset does a full reload.

### 5.19 Demo tools ✅
- **Time machine** (`POST /demo/time`):
  - `jump_next_occasion`: to 7 days before the soonest occasion more than 7 days away; its reminder shows even if it's set to fewer days.
  - `plus_day`
  - `reset`: back to today
  - Each change runs this user's due jobs at once, catching up reminders, deliveries and fund deadlines.
- **Reset demo data** (`POST /demo/reset`): the account goes back to its seed (keeping `onboarded`), and its jobs and the PIN lock are cleared.
- **Nightly reset:** all demo accounts reset in the 03:00 hour (VN) by the worker. A marker item makes overlapping runs reset only once.

### 5.20 PWA, offline, accessibility ✅
- **Installable PWA:** the shell works offline, with a banner explaining that data and the agent need a connection.
- **Updates:** checked every 15 minutes; the new version takes over without "close all tabs".
- **Mobile-first layout:** bottom tabs, scroll to top when changing route, and loading / empty / error states on every screen (DESIGN.md §6).

### 5.21 Gift email ✅ (sending needs an email API key)
- **When:** right after a gift or card + money transfer is paid (`POST /orders/:id/approve`), if the recipient has an email. Not for bulk employee orders or group-fund purchases.
- **Content** (in the sender's language): "<Sender> gửi tặng bạn một món quà 🎁"; what is coming (the gifts, or the amount with a card); when (the delivery slot, "e-gift ready", or "money already in your wallet"); an "Open your card" button to `/c/:slug` when the order has a card; a footer saying the wallet and delivery are simulated. Names are HTML-escaped.
- **Sending:** `EMAIL_PROVIDER` (brevo default, or resend), `EMAIL_API_KEY`, `EMAIL_FROM` (a verified sender) on the api Lambda; 6 s timeout. Brevo can send to anyone from a verified single sender; Resend needs a verified domain to reach anyone but the account owner.
- **Never blocks payment:** the payment has already committed. The result is stored on the order as `email: {to, status: sent | failed | not_configured, at}`.
- **Order detail:** "Emailed the card link to …" when sent. Otherwise a "Send by email" button opens the sender's own mail app with the address, subject and card link filled in. Without an address, a link to add one.

### 5.22 Admin dashboard ✅ (view only)
- **Who:** accounts in the Cognito group `admin`, managed with `bash infra/admin.sh <email>` / `--remove <email>` / `--list` from CloudShell. The API reads the group from the access token (`cognito:groups`), so a change takes effect at the next sign-in. `GET /me` returns `isAdmin`; Settings shows "Quản trị" only then. Everyone else gets 403 from the API.
- **Page `/admin`:** a full-width desktop web page (its own `WideShell`, outside the phone column; stacks on small screens) with summary tiles (accounts, new in 7 days, paid in 7 days, open funds, chats in 7 days, wallets total); the cross-account money check (`checkMoney` on every account); a users table (demo or self-signed-up, wallet, spent this month, orders, last chat); the 20 most recent orders; orders by status; funds by status with those due in 3 days; agent use over 7 days (chats, people, tool steps and average time, safety-check steps, top tools) and a link to the CloudWatch dashboard for errors and alarms.
- **View only:** no actions that change data.
- **How it reads:** `GET /admin/overview` scans the table for profiles, then one Query per account (`backend/shared/admin.ts`), on every request. Fine at demo size (capped at 500 accounts, flagged when cut). A real deployment would keep an account index and running counters instead.
- **Since §5.23** the admin page also has tabs that change data (shops, review, accounts, Giftie vouchers, disputes, audit log); every change is written to the audit log.

### 5.23 Shop partners ✅ (docs/PARTNERS.md)
- **Shops deliver their own orders.** Each product belongs to a shop (`partnerId`); an order holds one shop's products. Users only see active products of active shops, in areas the shop delivers to.
- **Shop portal `/partner`** for accounts with a shop membership (`GET /me` returns `partner`): order queue and actions, products and vouchers (reviewed by an admin), delivery settings, payouts, staff. Routes: `/partner/*` in `backend/api/partnerRoutes.ts`; logic in `backend/shared/partners.ts` and `fulfilment.ts`.
- **New-order alert** (portal, every page): the queue refreshes every 15 s, also in a background tab. An order waiting for acceptance shows a banner with the time the most urgent one has left (red at ≤ 10 minutes) and a button to the queue, puts the count in the tab title ("(2) Kênh người bán") and the Orders tab badge, and a new one plays a short chime (Web Audio; works after the first click on the page; "Âm báo" on/off is remembered in the browser). No email, SMS or push: the Lambda can't send them (SPEC §8).
- **Order states** add `failed` (the shop couldn't deliver: the user picks a new slot or a refund) and `refunded`. A manual shop's paid order waits at `paid` until accepted; the `accept_deadline` job refunds it if nobody accepts in time.
- **Payouts:** a delivered order credits the shop's wallet with its share, held for 7 days (`PAYOUT_HOLD_DAYS`) so a refund after delivery comes out of money the shop still has; the owner withdraws only what is released (§9.4.11).
- **Admin:** invites shops, sets commission, suspends shops, disables accounts, reviews products and vouchers, runs Giftie vouchers, refunds failed or delivered orders; everything lands in the audit log.
- **Demo:** `hoamoclan` is the owner of Hoa Mộc Lan (manual shop). Limits: PARTNERS.md "Limits of this build".

### 5.24 Shop tab (buy without the assistant) ✅
- **Where:** Home → quick action "🛍️ Cửa hàng" → `/shop`: search over every product (accent-insensitive), category chips, the deals the user can use now (their vouchers, shop offers and Giftie offers), and the partner shops with what they sell, where they deliver and their deals. `/shop/:id` is one shop; tapping a product opens the buy sheet.
- **Buy sheet:** quantity (up to 3, within stock), who it is for (saved people), deliver to them or to me, address (saved, or typed and then saved like in chat), an optional date and the shop's own delivery windows, an optional card message (becomes a card the shop prints if it prints cards), and the live price with the best vouchers applied automatically.
- **Same rules as the assistant:** `POST /shop/quote` prices the cart with the same optimiser; `POST /shop/checkout` runs the assistant's own `request_approval` tool, so one shop per order, stock, delivery area, capacity, limits and duplicate-order checks are identical. The order is created waiting for approval and the payment sheet opens on its order page (PIN).

### 5.25 Vouchers in the Wallet, and promo codes ✅
- **One list.** Wallet → Vouchers shows every voucher the user can see: their own (👛), shop offers (🏪 shop name) and Giftie offers (🎁), from `GET /vouchers` (`walletVouchers`, backend/shared/partners.ts). Usable ones come first; used up, paused, not started, run out, or expired in the last 30 days stay below, greyed, with the reason. The Shop's deals strip shows the same usable ones plus the ones this user already used (marked "Đã dùng"), so a voucher never just disappears.
- **One rule for every screen.** `voucherState` decides usable / used / expired / upcoming / paused / soldOut; pricing, payment, the assistant, the Shop and the Wallet all go through it.
- **Promo codes.** An admin (Giftie voucher) or a shop (reviewed like any offer) can tick "Code only": the offer is hidden from the deals until a user types its code in the Wallet (`POST /vouchers/redeem`), which stores a `CLAIM#<offerId>` item in the user's partition. A code-only offer is one use per person unless set otherwise. Typing a public offer's code just confirms it's already available. Wrong codes are limited to 10 per user per hour (a `RATE#redeem#<hour>` counter with TTL), so codes can't be guessed. Seed: `GIFTIE50` (−50.000₫ from 400k, Giftie-funded).
- Vouchers are applied automatically at checkout (at most one discount voucher and one delivery voucher); there's nothing to pick.

---

## 6. Data, API and jobs

### 6.1 Data model
Shapes are in `src/shared/contracts.ts` (the API types, shared by web and backend). Storage is one DynamoDB table: user data in `USER#<id>`, the catalog in `CATALOG`, fund contributions and feed in `FUND#<id>`, and pending jobs in GSI1 (`JOB#pending`, sorted by `runAt`).

| Entity | Key fields |
|---|---|
| UserProfile | wallet, txnCap, monthlyCap, monthSpent (derived), monthlyGiftBudget, timeOffsetDays, today (derived), language, persona, onboarded |
| Recipient | name, relationship, kinshipTerm, birthday, address, deliveryArea, email, interests, memories[], notes |
| Memory | text, source (user / agent), createdAt |
| Occasion | recipientId, type, title, date, recurring, reminderDaysBefore |
| Product | merchant, category, name, description (data only), price, imageUrl, tags, deliveryAreas ([] = e-gift) |
| Voucher | code, type (percent / fixed / free_ship), value, maxDiscount, minSpend, scope, stackable, expiresAt |
| Order | type, recipientId, items, transferAmount, voucherIds, subtotal / discount / shipping / total, status, statusHistory, deliverySlot, cardId, groupFundId, employeeIds, email (gift email result) |
| Pin | salt, hash (scrypt) under `USER#<id>` / `PIN` |
| Card | templateId, message, style, mode, language, fromNames, publicSlug |
| GroupFund | organizerName, giftPlan, targetAmount, collected, approvedMaxPrice, approvalAt, status, deadline, deadlineAction, orderId, publicSlug |
| Contribution | name, amount, status (paid / unpaid / refunded), simulated, remindedAt, wish, refundedAmount |
| LedgerEntry | kind, signed amount, balanceAfter, orderId / fundId |
| Notification | type, title, body, link (in-app route), read |
| Conversation / ChatMessage / AgentTrace | messages with blocks; per-step traces; TTL 30 days |
| Employee | department, birthday, address, policyBudget |
| Job | kind (`delivery_step`, `fund_deadline`, `reminder`), runAt (shifted clock), attempts ≤ 3 |

### 6.2 REST API (`VITE_API_URL`)
Every route needs a Cognito token except `/health`, `/public/*` and `/momo/ipn`. Input is validated (`validate.ts`); errors are `{error, message}` with HTTP 400 / 401 / 403 / 404 / 409 / 422 / 429 / 503 (catalogue in §9.7). A disabled account gets 403 `account_disabled` on every route.

| Area | Routes |
|---|---|
| Profile | `GET /me` (opens a new account; includes `pinSet`), `PATCH /me` (name, language, caps with PIN when raising, budget, onboarded), `POST /me/pin` (create, or change with `currentPin`) |
| Wallet | `GET /ledger`, `POST /wallet/topup` (PIN), `GET /vouchers`, `POST /vouchers/redeem` |
| People | `GET/POST /recipients`, `GET/PATCH/DELETE /recipients/:id`, `DELETE /recipients/:id/memories/:memoryId` |
| Occasions | `GET/POST /occasions`, `DELETE /occasions/:id` |
| Insight | `GET /insights/budget` |
| Orders | `GET /orders`, `GET /orders/:id`, `POST /orders/:id/approve` (PIN), `POST /orders/:id/cancel`; after a failed delivery `GET /orders/:id/slots`, `POST /orders/:id/reschedule`, `POST /orders/:id/refund` |
| Cards | `POST /cards/compose`, `PATCH /cards/:id`, `GET /public/cards/:slug` |
| Inbox | `GET /notifications`, `POST /notifications/:id/read` |
| Chats | `GET /conversations`, `GET /conversations/:id` |
| Funds | `GET /funds`, `GET /funds/:id`, `POST /funds/:id/approve` (PIN), `/remind`, `/simulate`, `/expire`, `/deadline-action`; public `GET /public/funds/:slug`, `POST /public/funds/:slug/contribute` |
| Team | `GET /team/employees` |
| Demo | `POST /demo/time`, `POST /demo/reset` |
| Shop tab | `GET /shop`, `GET /shop/:id`, `POST /shop/quote`, `POST /shop/checkout` |
| Shop portal (members) | `GET /partner/me`, `GET/POST /partner/products`, `PATCH /partner/products/:id`, `GET/POST /partner/vouchers`, `PATCH /partner/vouchers/:id`, `GET /partner/redemptions`, `GET /partner/orders`, `POST /partner/orders/:owner/:id/:action`, `GET/PUT /partner/settings`, `GET /partner/payouts`, `POST /partner/payouts/withdraw`, `GET/POST /partner/members`, `DELETE /partner/members/:userId` |
| Admin (group `admin`) | `GET /admin/overview`, `GET/POST /admin/partners`, `PATCH /admin/partners/:id`, `POST /admin/accounts/:userId/disable` and `/enable`, `GET /admin/review`, `POST /admin/review/:kind/:id/approve` and `/reject`, `GET/POST /admin/vouchers`, `PATCH /admin/vouchers/:id`, `GET /admin/disputes`, `POST /admin/refunds`, `GET /admin/audit` |

The agent is a separate URL (`VITE_AGENT_URL`, §4.1).

### 6.3 Background jobs (worker, every minute)
- **Due jobs:** a job is due when `runAt ≤ now + owner's timeOffsetDays`. Handlers are idempotent; a job is retried up to 3 times. Users run in parallel, and one user's jobs run in order.
  - `delivery_step`: moves a parcel along (§5.5).
  - `fund_deadline`: marks a fund `deadline_missed` and asks the organizer, or retries a failed auto-buy. An extended deadline just moves the job.
  - `reminder`: writes the inbox item and re-arms a yearly occasion. It re-reads the occasion, so an edited or deleted one is respected.
  - `accept_deadline`: a manual shop's paid order still at `paid` when the deadline passes is refunded in full ("<shop> chưa xác nhận đơn kịp thời").
- **Nightly reset:** in the 03:00 hour VN (§5.19).

---

## 7. Non-functional requirements

| Area | Requirement |
|---|---|
| Security | Function URLs are public; every private route verifies the Cognito token. Secrets are masked before storage. Catalog content is untrusted data. Card and fund public pages expose no message text in previews. Only same-app redirects after login |
| Backups | Point-in-time recovery on the table (35 days, any second; `setup.sh` turns it on) and named snapshots that never expire (`bash infra/backup.sh snapshot <label>`, e.g. before judging). A restore creates a new table (`backup.sh restore <snapshot or time>`); `backup.sh use <table>` points the app at it after a sign-in check, and switches back if the check fails. Nothing is ever restored over the live table |
| Privacy | Chats and traces expire after 30 days; memories can be viewed and deleted (§5.10) |
| Consistency | Money writes are transactional with optimistic locks; status writes are conditional; jobs are idempotent. `infra/check-money.sh` verifies after smoke tests and before judging that the ledger chain, the debits for paid orders, fund collected = contributions paid, and refunds ≤ paid all hold |
| Capacity | The account allows at most 10 concurrent Lambdas, so about 10 simultaneous chats. Rate limit 40 turns per user per hour. Load test at 8 concurrent chats (B4.13) still to do |
| Latency | Steps and blocks stream as they happen; a turn stops starting model calls after 60 s; prompt caching on |
| Quality | Unit tests (`npx vitest run` from the repo root), including the decision tables and state machines of §9. 28 end-to-end agent evals on real Nova (`infra/run-evals.sh`, `evals/cases.json`), required before every agent deploy. Live API tests against the deployed API (`infra/test-api.sh`, §9 rule by rule). Smoke scripts for funds and the agent. Test design and results: TESTING.md |
| Accessibility / i18n | vi and en everywhere, including the agent's replies; mobile-first with clear states |

---

## 8. Out of scope and known limitations

- **Simulated:** wallet and ledger, courier and tracking, merchants and catalog, group contributors (no real wallet), employees.
- **Not built:**
  - MoMo sandbox top-up (a demo top-up exists, §5.17)
  - customer-initiated disputes for delivered orders (an admin refunds on request), proof-of-delivery photos, push or email notifications to shops
  - phone verification, MoMo identity linking, social sign-in, MFA, deleting an account
  - gift email for group-fund purchases and bulk employee orders
  - real e-gift code delivery
  - push notifications (inbox only)
  - AI-generated card images (Stability needs an AWS Marketplace subscription; theme-matched pre-made backgrounds are used instead)
- **Agent:** probabilistic. Nudges and server checks cover the known failure patterns, but new conversation shapes can still go off-script; money safety never depends on the model (M1–M4).
- **Operations:** manual deploys from CloudShell, a single sandbox account and environment. Monitoring (`infra/monitoring.sh`): CloudWatch dashboard `giftie`, 14 alarms, metrics from the app's log lines, 30-day log retention; the alarms don't notify anyone yet, and there is no uptime check or tracing.
- **Before a real launch:** a real payment provider and merchant integration, real identity (MoMo account linking), monitoring and alerting, a load-tested capacity plan above the 10-Lambda limit, staging + CI deploys, cross-region backup copies (AWS Backup needs an IAM role this account can't create), and a privacy and payments compliance review.

---

## 9. Testable rules

The same behaviour as §1–§8, restated as exact rules a test can check. Each rule has an id (used by TESTING.md and the tests). Amounts are VND integers; "₫" is omitted. Dates are `YYYY-MM-DD` on the user's shifted clock (T1) unless an instant is meant. A rule that says "400" means HTTP 400 with `{error: "bad_request"}` unless another code is named.

### 9.1 Roles and permissions

| Action | Anonymous | User | Shop staff | Shop owner | Admin |
|---|---|---|---|---|---|
| `/health`, `/public/*` (card page, fund page, contribute) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Any other route | 401 | ✅ (own data only) | ✅ | ✅ | ✅ |
| `/partner/*` reads, order actions, products, vouchers | 401 | 403 `forbidden` | ✅ | ✅ | 403 unless also a member |
| `PUT /partner/settings`, staff add/remove, withdraw | 401 | 403 | 403 `owner_only` | ✅ | 403 unless also the owner |
| `/admin/*` | 401 | 403 `forbidden` | 403 | 403 | ✅ |

- **P1** A user only ever reads or changes their own partition: another user's order id gives 404, never their data.
- **P2** A disabled account (admin "Disable") gets 403 `account_disabled` on every API route and an `account_disabled` stream error from the agent. Admins are never blocked. An admin can't disable themselves (409 `self`).
- **P3** A suspended shop's members can still read (`/partner/me`, orders, products, vouchers, payouts) and act on existing orders, but writes that create or change products, vouchers, settings or staff give 403 `shop_suspended`. Its products and offers disappear for users within a minute (cache).
- **P4** An invited shop becomes `active` the first time a member opens the portal.
- **P5** Owner can't be removed from staff (409 `owner`); adding someone who works for another shop gives 409 `member_elsewhere`.

### 9.2 Input domains (boundary values)

Strings are trimmed; an empty or whitespace-only required string is 400; a string longer than its max is 400. Integers must be whole JSON numbers (not strings, not decimals). Unknown fields are ignored. Dates must be real calendar dates (`2026-02-30` is 400).

| Id | Route · field | Valid | Invalid → result |
|---|---|---|---|
| D1 | PIN (`/me/pin`, approve, top-up, raise cap) | exactly 6 digits | 5 or 7 digits, letters → 400 `invalid_pin` (set) or 403 `wrong_pin` (check) |
| D2 | `POST /me/pin` new PIN | not trivial | one repeated digit (`111111`), a run up or down (`123456`, `987654`) → 400 `weak_pin` |
| D3 | `PATCH /me` name | 1–40 chars | 41 → 400 |
| D4 | `PATCH /me` txnCap / monthlyCap / monthlyGiftBudget | 0–50,000,000 / 0–200,000,000 / 0–200,000,000 | −1, above max, 1.5, "100" → 400 |
| D5 | `POST /recipients` name / relationship / kinshipTerm | 1–60 / 1–40 / 1–20 (kinship may be omitted: a default is derived) | empty, over max → 400 |
| D6 | recipient birthday | a real past or present date | `2026-02-30`, `30/11/2026` → 400 |
| D7 | recipient email | valid address ≤ 120, stored lower-case | `a@b`, `x` → 400 `invalid_email` |
| D8 | recipient interests | ≤ 20 items, each 1–60 | 21 items → 400 |
| D9 | `POST /occasions` title / type / reminderDaysBefore | 1–80 / one of 9 types / 0–60 (default 7) | 61, −1, unknown type → 400 |
| D10 | `POST /cards/compose` draft | ≤ 1000; required for `polish` and `refine` | polish without draft → 400 |
| D11 | `PATCH /cards/:id` message | 1–1000 | 1001 → 400; card of a delivered/refunded/cancelled order → 409 `card_locked` |
| D12 | `POST /wallet/topup` amount | 10,000–2,000,000 in steps of 10,000; balance after ≤ 20,000,000 | 9,999 / 2,000,001 → 400; 15,000 → 400 `bad_amount`; over the balance cap → 409 `balance_cap` |
| D13 | `POST /vouchers/redeem` code | 1–20 chars, case-insensitive | 21 chars → 400 |
| D14 | `POST /public/funds/:slug/contribute` name / amount / wish | 1–40 / 10,000–10,000,000 / ≤ 200 | 9,999 → 400; organizer's name → 409 `name_taken` |
| D15 | `POST /funds/:id/approve` approvedMaxPrice | 10,000–50,000,000 | outside → 400 |
| D16 | `POST /shop/quote`, `/shop/checkout` items | 1–5 lines, quantity 1–3 (default 1) | 0 lines → 404 `unknown_product`; quantity 4 → 400 |
| D17 | shop checkout card message | ≤ 1000 | 1001 → 400 |
| D18 | partner product name / description / price / stock / tags | 1–80 / 1–600 / 10,000–50,000,000 / 0–100,000 or none / ≤ 10 × 1–40 | price 9,999 → 400; area outside the shop's areas → 400 `bad_area` |
| D19 | offer (shop or Giftie) code | 3–20 letters or digits, upper-cased, unique | `AB`, `HOA-10` → 400 `bad_code`; existing code → 409 `code_taken` |
| D20 | offer value / maxDiscount / minSpend | 1–5,000,000 (percent 1–90) / 1,000–5,000,000 / 0–50,000,000 | percent 91 → 400 `bad_value` |
| D21 | offer budget / usageCap / perUserLimit | 10,000–1,000,000,000 / 1–1,000,000 / 1–100 | outside → 400; a code-only offer without a per-user limit gets 1 |
| D22 | partner settings windows / fee / leadDays / capacity | ≤ 6 windows `HH:MM`, from < to / 0–500,000 / 1–14 / 1–500 | `10:00`–`09:00` → 400 `bad_window` |
| D23 | refund amount (shop, admin) | 1,000 – what's left to refund | more than left → capped to what's left; 0 left → 409 `not_refundable` |
| D24 | shop/admin reasons | failed, reject, refund: 1–200 (refund reason required); review reject 1–300 | empty refund reason → 400 `reason_required` |
| D25 | agent message | 1–2000 chars | 2001 → 400 |
| D26 | admin new shop name / ownerEmail / commissionPct | 1–60 / email or username 3–40 / 0–50 | existing slug → 409 `shop_exists` |

### 9.3 State machines

#### 9.3.1 Order status (`NEXT_STATUS`)

| From \ To | paid | cancelled | scheduled | out_for_delivery | delivered | failed | refunded |
|---|---|---|---|---|---|---|---|
| pending_approval | ✅ PIN | ✅ cancel | | | | | |
| paid | | | ✅ pay (courier) / accept (shop) | | ✅ e-gift, transfer | | ✅ reject, accept timeout, refund |
| scheduled | | | | ✅ worker / shop "out" | ✅ shop | ✅ shop | ✅ refund |
| out_for_delivery | | | | | ✅ worker / shop | ✅ shop | ✅ refund |
| failed | | | ✅ user reschedule | | | | ✅ refund |
| delivered | | | | | | | ✅ refund (full) |
| refunded, cancelled | final | | | | | | |

- **O1** Every transition not in the table is refused: 409 `bad_status` (shop actions) or `not_pending` (approve, cancel).
- **O2** A partial refund keeps the status; the order becomes `refunded` when `refundedAmount = total`.
- **O3** Paying a parcel of a manual shop leaves it at `paid` with `acceptBy` = min(now + 30 min, slot start − 2 h), at least now + 5 min; the `accept_deadline` job refunds it if still `paid` then.
- **O4** `statusHistory` gets one entry per transition, in order, with a note for failures and refunds.
- **O5** The order page's timeline follows the current delivery attempt (steps after the last failure) and lists every failure with its reason.

#### 9.3.2 Group fund status

`collecting → reached → ordered`; `collecting → deadline_missed → extended (→ collecting rules again) | downgraded | refunded`.
- **F1** Contributions are accepted only in `collecting` or `extended`, and only once the organizer has pre-approved (409 `not_approved`).
- **F2** Reaching the target moves to `reached` and auto-buys once (conditional write).
- **F3** `deadline-action` only from `deadline_missed` (409 `not_missed`); two concurrent choices → one wins.

#### 9.3.3 Product and offer review

`draft → pending → active ↔ paused`, `pending → rejected → pending` (submit). Editing a live product's content keeps it live and puts the change in `pending` until approved or rejected; editing a live offer's terms sends the offer back to `pending`. Invalid actions → 409 `bad_status`.

#### 9.3.4 Shop status
`invited → active` (first portal visit) `↔ suspended` (admin, with a reason in the UI).

#### 9.3.5 PIN guard
`ok → (wrong PIN ×5 in a row) → locked 5 min → ok`. A right PIN resets the count. While locked every PIN check is 429 `pin_locked`, even with the right PIN.

#### 9.3.6 Voucher state for one user (`voucherState`)
See §9.4.3.

### 9.4 Decision tables

#### 9.4.1 Payment approval (`POST /orders/:id/approve`), checked in this order

| # | Condition | Result |
|---|---|---|
| 1 | PIN locked | 429 `pin_locked` |
| 2 | no PIN set and not a demo account | 403 `pin_not_set` |
| 3 | wrong PIN | 403 `wrong_pin` (5th → locked) |
| 4 | order missing | 404 |
| 5 | shop not active | 409 `shop_unavailable` |
| 6 | status ≠ pending_approval | 409 `not_pending` |
| 7 | group order | 400 `unsupported_order` |
| 8 | total > txnCap | 409 `over_txn_cap` |
| 9 | monthSpent + total > monthlyCap | 409 `over_monthly_cap` |
| 10 | total > wallet | 409 `insufficient_funds` |
| 11 | price, vouchers or slot changed | 409 `price_changed` / `slot_unavailable` |
| 12 | stock gone | 409 `out_of_stock` |
| — | otherwise | 200: debit, ledger, status (§9.3.1), stock −qty, offer use counted, inbox item, delivery or accept job |

`monthSpent` = this month's (shifted) gift payments, transfers, contributions and auto-buys minus this month's refunds, never below 0. Equal to a cap is allowed (`>` refuses).

#### 9.4.2 Voucher combination (`optimizeVouchers`)

| Voucher | Applies when | Value |
|---|---|---|
| percent | not expired; scope matches ≥ 1 item; matching items ≥ minSpend; not groupOnly (unless a group order) | floor(base × value / 100), ≤ maxDiscount, ≤ base |
| fixed | same | min(value, base) |
| free_ship | order has shipping; subtotal ≥ minSpend | min(value, base shipping); never the evening slot fee |

At most one store voucher (percent/fixed) + one free_ship. Two together only if both are `stackable`. The lowest total wins; on a tie, fewer vouchers.

#### 9.4.3 Voucher state (Wallet, Shop deals, pricing)

| Checked in order | State | Shown | Usable |
|---|---|---|---|
| an offer in draft, pending or rejected | — | hidden | no |
| expiresAt < now, or status expired | expired | greyed (only if expired ≤ 30 days ago) | no |
| this user's uses ≥ perUserLimit | used | greyed | no |
| paused, or its shop isn't active | paused | greyed | no |
| startsAt > now | upcoming | greyed | no |
| usedCount ≥ usageCap, or discountGiven ≥ budget | soldOut | greyed | no |
| otherwise | usable | yes | yes |

A use counts while the order isn't `pending_approval`, `cancelled` or `refunded`. A code-only offer is hidden until the user redeems its code. A full refund gives the use back to the offer's count and budget.

#### 9.4.4 Redeeming a code (`POST /vouchers/redeem`)

| Condition (in order) | Result |
|---|---|
| no live offer with that code (case-insensitive) | 404 `unknown_code` (or 409 `already_have` if it's one of the user's own vouchers); counts toward 10 wrong codes / hour → then 429 `too_many_tries` |
| already redeemed by this user | 409 `already_have` |
| state expired / used / paused / soldOut | 409 `code_expired` / `code_used` / `code_paused` / `code_sold_out` |
| public offer | 200, `alreadyPublic: true` |
| code-only offer | 200, `alreadyPublic: false`; now in the Wallet and applied at checkout |

#### 9.4.5 Delivery eligibility (Shop quote and checkout, `request_approval`)

| Product | Destination area | Result |
|---|---|---|
| e-gift (no areas) | any | deliverable, no slot, no shipping |
| parcel | area in the product's and the shop's areas | deliverable, needs a slot from the shop's windows, ≥ leadDays ahead |
| parcel | area unknown (no city in the address) | refused: "Ghi rõ thành phố" |
| parcel | area not served | `deliverable: false`; checkout refused |
| parcel | no address for recipient (or sender when "to me") | refused: "Chưa có địa chỉ giao" |
| parcel | slot full (capacityPerWindow) | that slot isn't offered; checkout refused "Khung giờ này đã kín" |
| any | items from two shops | 409 `mixed_shops` |

The area comes from the typed address (`areaFromAddress`: Hà Nội/HN, Hồ Chí Minh/HCM/Sài Gòn/Thủ Đức, Đà Nẵng), else the recipient's saved area, else the sender's address.

#### 9.4.6 Refunds (`refundOrder`, split by `src/lib/refund.ts`)

| Who | Allowed from | Amount | Who pays |
|---|---|---|---|
| shop "reject" | paid | full | held money (shop wasn't paid) |
| accept timeout (worker) | paid | full | held money |
| user | failed | what's left | held money |
| shop "refund" | delivered and settled | 1,000 – what's left, reason required | the shop's proportional share, Giftie the rest |
| admin | paid, scheduled, out_for_delivery, failed, delivered | 1,000 – what's left, reason required | before settlement: held money; after: shop share (default) or Giftie in full |

- **R1** Shop share after settlement = round(shopNet × refundedAfter / total) − already taken from the shop; Giftie pays amount − shop share (below 0 when Giftie's vouchers had paid the shop more than the user did).
- **R2** The user's credit, the order's `refundedAmount` and `refundedByShop`, the inbox item and the shop's wallet debit commit together, conditional on the status and refund total read; a concurrent refund retries, never double-refunds.
- **R3** `refundedAmount` never exceeds `total`; `refundedByShop` never exceeds `settled.shopNet`.
- **R4** Every refund is in the audit log: `order.refund.held | shop | giftie` (admin), `order.refund` (shop or user).

#### 9.4.7 Settlement (`settlement`)

| Voucher funder | Lowers the shop's base? | Who bears it |
|---|---|---|
| shop | yes (store voucher) / shipping (free_ship) | shop |
| giftie (or the user's own voucher) | no | Giftie |

base = subtotal − shop store vouchers; commission = round(base × pct / 100), pct = shop override, else e-gift 8, experiences 15, others 12; shopNet = base − commission + shipping − shop free-ship. Check: shopNet + commission = paid + Giftie-funded discounts.

#### 9.4.8 Top-up (`POST /wallet/topup`)

| Condition (in order) | Result |
|---|---|
| amount not an integer in 10,000–2,000,000 | 400 |
| amount not a multiple of 10,000 | 400 `bad_amount` |
| PIN locked / wrong | 429 `pin_locked` / 403 `wrong_pin` |
| balance + amount > 20,000,000 | 409 `balance_cap` |
| otherwise | 200, balance + amount, one `topup` ledger entry |

#### 9.4.9 Shop order actions (`POST /partner/orders/:owner/:id/:action`)

| Action | From | To | Needs |
|---|---|---|---|
| accept | paid | scheduled | — |
| reject | paid | refunded (full) | optional reason |
| out | scheduled | out_for_delivery | — |
| delivered | scheduled, out_for_delivery | delivered (+ settlement) | optional note |
| failed | scheduled, out_for_delivery | failed | reason (default "Không giao được") |
| refund | delivered and settled | refunded or same (partial) | reason; amount optional |
| printed | any of the shop's orders | same, marks `cardPrintedAt` | — |

An order of another shop → 404. Each action writes the audit log and an inbox item for the user where the user should know (accepted, out, delivered, failed, refunded).

#### 9.4.11 Payout holding period (`payoutSplit`)

A delivered order's sale is written with `availableAt` = settlement time + 7 days (`PAYOUT_HOLD_DAYS`). Times are compared as instants.

| Ledger entry | Counts as |
|---|---|
| sale with `availableAt` > now | held: the sale plus the refunds of that order (never below 0 per order) |
| sale with `availableAt` ≤ now, or written before the holding period existed | available |
| payout, refund of a released order | lowers available |

- **H1** available = balance − held (it can be below 0 after a refund larger than what was released); the payouts page shows available, held and the next release date.
- **H2** Withdraw takes exactly what is available; available ≤ 0 → 409 `nothing_to_withdraw`. Owner only (P5).
- **H3** A refund of a held order lowers that order's held money first; one of a released order lowers what is available.

#### 9.4.10 Deleting a person (`DELETE /recipients/:id`)

| The person has | Result |
|---|---|
| an order `pending_approval`, `paid`, `scheduled`, `out_for_delivery` or `failed` | 409 `person_busy` |
| a fund `collecting`, `extended`, `reached` or `deadline_missed` | 409 `person_busy` |
| otherwise | 200; occasions, reminders and memories go; past orders keep the name |

### 9.5 Money invariants (checked by `infra/check-money.sh`, and by the tests after every money step)

- **I1** Ledger chain: each `balanceAfter` = previous + amount; the last equals the wallet balance.
- **I2** Every paid wallet order (gift, transfer) has exactly one debit equal to its total; no debit points at an unpaid order.
- **I3** Refund credits per order = `refundedAmount` ≤ total.
- **I4** A settled order: shopNet + commission = total + Giftie-funded discounts; `refundedByShop` ≤ shopNet; nothing taken from a shop for an order it wasn't paid for.
- **I5** Funds: collected = paid contributions; a finished fund has its order or refunded everyone; refunds ≤ paid.
- **I6** The wallet never goes below 0 and never above 20,000,000 through a top-up.

### 9.6 Usability rules

- **U1** Every screen has loading, empty and error states with a retry.
- **U2** No browser pop-ups (`alert`, `confirm`, `prompt`); risky actions (refund, suspend, disable, reject, delete a person) confirm inline and say what will happen.
- **U3** Money amounts are shown as `1.234.000₫` everywhere; the amount on a button is the amount that will move.
- **U4** Error messages say what to do next, in the UI language; a server error code maps to a translated message.
- **U5** Touch targets ≥ 40 px on mobile; no horizontal scroll at 360 px width.
- **U6** After an action, the screen shows its result without a manual refresh (queries invalidated).
- **U7** Vietnamese and English strings exist for every key (no raw keys like `wallet.topUp.title` on screen).

### 9.7 Error codes

| HTTP | Codes |
|---|---|
| 400 | `bad_request`, `invalid_pin`, `weak_pin`, `invalid_email`, `invalid_name`, `bad_amount`, `bad_code`, `bad_value`, `bad_date`, `bad_area`, `bad_window`, `reason_required`, `unknown_recipient`, `unknown_products`, `unsupported_order` |
| 401 | `unauthorized` |
| 403 | `forbidden`, `wrong_pin`, `pin_not_set`, `account_disabled`, `shop_suspended`, `owner_only` |
| 404 | `not_found`, `unknown_product`, `unknown_code` |
| 409 | `not_pending`, `bad_status`, `changed`, `over_txn_cap`, `over_monthly_cap`, `insufficient_funds`, `price_changed`, `slot_unavailable`, `out_of_stock`, `shop_unavailable`, `mixed_shops`, `cannot_order`, `person_busy`, `card_locked`, `name_taken`, `not_collecting`, `not_approved`, `not_missed`, `nothing_affordable`, `not_refundable`, `nothing_to_withdraw`, `code_taken`, `already_have`, `code_expired`, `code_used`, `code_paused`, `code_sold_out`, `balance_cap`, `shop_exists`, `member_elsewhere`, `owner`, `self` |
| 422 | `card_rejected` |
| 429 | `pin_locked`, `too_many_tries`, `rate_limited` (agent) |
| 503 | `writer_busy` |
