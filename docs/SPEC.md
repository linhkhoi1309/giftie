# Giftie — Functional Specification

What the app does, feature by feature, as built at `e0870ce` (1/12/2026). DESIGN.md has the screen layouts and visual style, and PLAN.md has the schedule and decisions. This document gives the behaviour, rules and limits each feature must keep. When code and this spec disagree, fix one of them; don't let them drift.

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

### 1.2 Demo accounts (seed)

| | Khôi | Lan | Hùng |
|---|---|---|---|
| Persona | solo | organizer | budget |
| Wallet | 5,000,000₫ | 3,200,000₫ | 2,100,000₫ |
| Per-payment cap | 2,000,000₫ | 2,000,000₫ | 1,500,000₫ |
| Monthly cap | 5,000,000₫ | 6,000,000₫ | 3,000,000₫ |
| Monthly gift budget | 1,500,000₫ | 800,000₫ | 1,000,000₫ |
| Story | Mẹ's birthday, Vy (partner), Ba, Chị Hà, Tùng in Đà Nẵng (e-gifts only) | Boss's birthday fund at 60%, a fund near its deadline, 8 employees | Wife Ngân, client anh Tuấn, over-cap demo |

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
- **Login** (`/login`): email + password. `?next=` accepts only same-app paths. There are no demo persona buttons.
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
- **Quick actions:** card only, group gift, and "🏢 Quà nhân viên" for company accounts.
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
- **Catalog:** 81 seed products across 10 categories (flowers, cakes, tea_coffee, plants, cosmetics, gadgets, experiences, egift, fashion, toys) from made-up merchants. Includes one prompt-injection product for testing S1. 🧪

### 5.4 Vouchers and pricing ✅
- **Combination rules:** at most one store voucher (percent or fixed) plus one shipping voucher (`free_ship`). A non-stackable voucher is used alone.
- **Scope:** scoped vouchers (merchant or category) discount only matching items, and their minimum spend counts only those items. `groupOnly` vouchers apply only to group-fund orders. Expired vouchers never apply.
- **Choosing:** every valid combination is tried and the lowest total wins; on a tie, fewer vouchers win.
- **Shipping:** 20,000₫ base for a physical item. The evening slot adds 15,000₫, which vouchers don't cover.
- **Price card:** lines for subtotal, each discount, shipping and slot fee, plus total and amount saved. Recomputed server-side at payment (M2).
- **Wallet → Vouchers tab:** lists the user's vouchers with expiry ("expiring soon" uses the shifted date). 15 voucher types in the seed.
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
- **Cancel:** only a pending order can be cancelled (`POST /orders/:id/cancel`). Refunds after payment ⛔ aren't offered.

### 5.8 Orders ✅
- **Types:** `gift`, `transfer`, `group`. Bulk employee orders are a `gift` with `employeeIds`.
- **State machine:**
  - `pending_approval → paid | cancelled`
  - `paid → scheduled | delivered`
  - `scheduled → out_for_delivery → delivered`
  - Any other transition is refused. Every change is kept in `statusHistory`.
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
- **Order states** add `failed` (the shop couldn't deliver: the user picks a new slot or a refund) and `refunded`. A manual shop's paid order waits at `paid` until accepted; the `accept_deadline` job refunds it if nobody accepts in time.
- **Admin:** invites shops, sets commission, suspends shops, disables accounts, reviews products and vouchers, runs Giftie vouchers, refunds failed deliveries; everything lands in the audit log.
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
Every route needs a Cognito token except `/health`, `/public/*` and `/momo/ipn`. Input is validated (`validate.ts`); errors are `{code, message}` with HTTP 400 / 401 / 403 / 404 / 409.

| Area | Routes |
|---|---|
| Profile | `GET /me` (opens a new account; includes `pinSet`), `PATCH /me` (name, language, caps with PIN when raising, budget, onboarded), `POST /me/pin` (create, or change with `currentPin`) |
| Wallet | `GET /ledger`, `GET /vouchers` |
| People | `GET/POST /recipients`, `GET/PATCH/DELETE /recipients/:id`, `DELETE /recipients/:id/memories/:memoryId` |
| Occasions | `GET/POST /occasions`, `DELETE /occasions/:id` |
| Insight | `GET /insights/budget` |
| Orders | `GET /orders`, `GET /orders/:id`, `POST /orders/:id/approve` (PIN), `POST /orders/:id/cancel` |
| Cards | `POST /cards/compose`, `PATCH /cards/:id`, `GET /public/cards/:slug` |
| Inbox | `GET /notifications`, `POST /notifications/:id/read` |
| Chats | `GET /conversations`, `GET /conversations/:id` |
| Funds | `GET /funds`, `GET /funds/:id`, `POST /funds/:id/approve` (PIN), `/remind`, `/simulate`, `/expire`, `/deadline-action`; public `GET /public/funds/:slug`, `POST /public/funds/:slug/contribute` |
| Team | `GET /team/employees` |
| Demo | `POST /demo/time`, `POST /demo/reset` |
| Admin | `GET /admin/overview` (admin group only) |

The agent is a separate URL (`VITE_AGENT_URL`, §4.1).

### 6.3 Background jobs (worker, every minute)
- **Due jobs:** a job is due when `runAt ≤ now + owner's timeOffsetDays`. Handlers are idempotent; a job is retried up to 3 times. Users run in parallel, and one user's jobs run in order.
  - `delivery_step`: moves a parcel along (§5.5).
  - `fund_deadline`: marks a fund `deadline_missed` and asks the organizer, or retries a failed auto-buy. An extended deadline just moves the job.
  - `reminder`: writes the inbox item and re-arms a yearly occasion. It re-reads the occasion, so an edited or deleted one is respected.
- **Nightly reset:** in the 03:00 hour VN (§5.19).

---

## 7. Non-functional requirements

| Area | Requirement |
|---|---|
| Security | Function URLs are public; every private route verifies the Cognito token. Secrets are masked before storage. Catalog content is untrusted data. Card and fund public pages expose no message text in previews. Only same-app redirects after login |
| Privacy | Chats and traces expire after 30 days; memories can be viewed and deleted (§5.10) |
| Consistency | Money writes are transactional with optimistic locks; status writes are conditional; jobs are idempotent. `infra/check-money.sh` verifies after smoke tests and before judging that the ledger chain, the debits for paid orders, fund collected = contributions paid, and refunds ≤ paid all hold |
| Capacity | The account allows at most 10 concurrent Lambdas, so about 10 simultaneous chats. Rate limit 40 turns per user per hour. Load test at 8 concurrent chats (B4.13) still to do |
| Latency | Steps and blocks stream as they happen; a turn stops starting model calls after 60 s; prompt caching on |
| Quality | 261 unit tests (`npx vitest run` from the repo root). 27 end-to-end agent evals on real Nova (`infra/run-evals.sh`, `evals/cases.json`), required before every agent deploy. Smoke scripts for funds and the agent |
| Accessibility / i18n | vi and en everywhere, including the agent's replies; mobile-first with clear states |

---

## 8. Out of scope and known limitations

- **Next: shop partners and admin management** (design only, `docs/PARTNERS.md`): shop partners run their own products, vouchers and deliveries through a partner portal; admins invite and suspend shops, disable users and review shop content.
- **Simulated:** wallet and ledger, courier and tracking, merchants and catalog, group contributors (no real wallet), employees.
- **Not built:**
  - MoMo sandbox top-up
  - refunds after payment
  - phone verification, MoMo identity linking, social sign-in, MFA, deleting an account
  - gift email for group-fund purchases and bulk employee orders
  - real e-gift code delivery
  - push notifications (inbox only)
  - AI-generated card images (Stability needs an AWS Marketplace subscription; theme-matched pre-made backgrounds are used instead)
- **Agent:** probabilistic. Nudges and server checks cover the known failure patterns, but new conversation shapes can still go off-script; money safety never depends on the model (M1–M4).
- **Operations:** manual deploys from CloudShell, a single sandbox account and environment. Monitoring (`infra/monitoring.sh`): CloudWatch dashboard `giftie`, 14 alarms, metrics from the app's log lines, 30-day log retention; the alarms don't notify anyone yet, and there is no uptime check or tracing.
- **Before a real launch:** a real payment provider and merchant integration, real identity (MoMo account linking), monitoring and alerting, a load-tested capacity plan above the 10-Lambda limit, staging + CI deploys, backups, and a privacy and payments compliance review.
