# Giftie — Roles: users, shop partners, admins (design)

Status: **built** (3/12/2026), with the limits listed under "What is built" below. SPEC §5.23 summarises it.

### What is built
- **Shops:** every seed merchant is a shop (`PARTNERS` partition). Hoa Mộc Lan is the demo shop run by hand: demo login `shop@giftie.demo`, orders wait for it to accept, it prints cards, 5 orders per slot. The other shops run themselves (`autoFulfil`), so the old demo timeline still plays.
- **Shop portal `/partner`** (desktop web page; Settings → Cửa hàng): overview stats and warnings, the order queue (accept / reject / out for delivery / delivered / failed, print card), products (new and edited content goes to review; stock and pause apply at once), shop vouchers with redemptions, delivery settings (areas, windows and fees, lead days, capacity, print cards), payouts (balance, ledger, withdraw) and staff (owner adds or removes by email).
- **Admin tabs on `/admin`:** shops (invite, commission override, suspend with a reason), review queue (approve / reject products, edits and vouchers), accounts (disable / enable), Giftie vouchers, disputes (failed deliveries, refund) and the audit log. The overview from §5.22 stays.
- **Money:** commission by category (e-gifts 8%, experiences 15%, others 12%) or per shop; settled into the shop wallet when delivered (e-gifts at payment); shop-funded vouchers come off the shop's share, Giftie-funded ones off Giftie's; refunds debit the shop if it was already paid. The money check also verifies `shop share + commission = paid + Giftie vouchers` and that no order is refunded more than it cost.
- **Users:** one shop per order (the agent says so); the slot picker uses the shop's windows, lead time and capacity; stock is checked and taken at payment; a manual shop has 30 minutes (and at least 2 hours before the slot) to accept, or the order refunds itself; a failed delivery offers a free new slot or a refund in the order screen.

### Limits of this build
- **Invites and disabling don't touch Cognito.** The Lambda role can't call Cognito's admin APIs, so a shop invite is a member record for the owner's email (they sign up with it) and a disabled account is a flag the API and agent check on every call. A disabled user can still sign in, then sees every call refused.
- Withdrawals are simulated (the balance goes to zero with a payout entry); there is no bank transfer.
- Product images are links, not uploads. No partner chat with users, no per-shop analytics beyond the overview, no automatic suspension (the warnings are shown, an admin decides).
- The admin disputes list reads every shop's queue on each request: fine at demo size.

The design below is unchanged and still describes the intended product.

**Key decision: the shop delivers.** There is no separate shipping partner. Each shop partner (florist, bakery, tea shop…) sells its own products, runs its own vouchers and delivers its own orders, with its own staff or the courier it already uses. Giftie is the marketplace and the AI assistant in the middle.

---

## 1. Roles at a glance

| | User | Shop partner | Admin |
|---|---|---|---|
| Who | Wallet owners buying gifts | A shop's owner or staff | Giftie operations staff |
| Signs in at | The app (phone) | Partner portal (desktop web) | Admin portal (desktop web) |
| Account created by | Self sign-up | Admin invite | Another admin (directory / SSO in production) |
| Products | Browse, buy | Create, edit, pause their own | Review and approve, hide any |
| Vouchers | Use at checkout | Create, edit, pause their own; see redemptions | Review and approve; Giftie-wide vouchers |
| Orders and delivery | Track their orders | See and fulfil their shop's orders; set delivery areas, slots and fees | View all; resolve disputes |
| Accounts | Their own | Their shop's staff | Users and partners: create, disable, enable |
| Money | Pay with PIN | See sales, commission, payouts | See everything; trigger refunds |

## 2. Accounts and access

- **Cognito groups:** `admin`, `partner` (users have no group). A partner account also carries its shop: a `PartnerMember` record (partnerId, role `owner` or `staff`), checked on every `/partner/*` call. The token's group alone is never enough to reach another shop's data.
- **Inviting a shop (admin):** the admin creates the Partner (name, contact, category, payout details), then invites the owner by email. Cognito `AdminCreateUser` sends a temporary password; the owner sets their own password on first sign-in (partners have no wallet or PIN). The owner can then invite their own staff.
- **Disable or enable (admin):** for any user or partner, Cognito `AdminDisableUser` plus `AdminUserGlobalSignOut`, so it takes effect at once. Disabling a **shop** also hides all its products and pauses its vouchers; its open orders stay visible so they can still be delivered or refunded.
- **Production hardening** (see the admin note in REFINEMENT.md): staff sign in through company SSO with MFA, a separate admin domain, roles from the directory, and every grant and data view audited.

## 3. Shop partner portal (desktop web)

A partner-only site with the same desktop layout as `/admin`. Sections:

### 3.1 Products
- **Create and edit:** name, category, description, price, images, tags, e-gift or physical, stock or "unlimited", and which of the shop's delivery areas it ships to.
- **Status:** `draft → pending review → active ↔ paused`, or `rejected` (with the admin's reason). Only `active` products of active shops reach users and the agent. **Editing** an active product's name, price or description sends the change for review, and the old version stays live until it's approved.
- **Safety:** descriptions are still treated as data, never instructions (SPEC S1). The prompt-injection product in today's seed is exactly the risk this review step catches.

### 3.2 Vouchers
- **Create and edit:** percent, fixed or free-ship; value, max discount, min spend; scope = this shop, or one of its categories; stackable or not; start and end dates; a total budget or a usage cap, and a per-user limit.
- **Status:** `draft → pending review → active ↔ paused → expired`. The voucher optimizer (SPEC §5.4) uses only active ones, so its rules stay unchanged: at most one store voucher plus one shipping voucher.
- **Who funds what:** a shop voucher's discount comes out of that shop's payout. Giftie-wide vouchers (created by admins) are funded by Giftie.

### 3.3 Redemptions
- **Per voucher:** times used, total discount given, orders and sales that used it, remaining budget.
- **Over time:** a daily chart, plus a CSV export.

### 3.4 Orders and delivery
- **Order queue:** each new paid order lands in the shop's queue with its gift(s), slot, recipient name and phone, the delivery address, and the card (printed card option).
- **Shipment states:** `paid → accepted → out_for_delivery → delivered`, or `failed`.
  - **Accept:** the shop must accept within a time limit (e.g. 2 hours, or before the slot's cut-off). If not, the order is auto-cancelled and refunded, and the user is offered another shop.
  - **Out for delivery:** the shop marks it when it leaves. The sender gets an inbox update.
  - **Delivered:** with an optional photo proof. The sender gets an update, and the recipient's card link stays live.
  - **Failed:** the shop gives a reason (not home, wrong address…). The sender chooses reschedule or refund.
- **What replaces today's timer:** the simulated courier (SPEC §5.5) goes away; status only moves when the shop updates it.
- **"Giao cho tôi" (hand-over):** this still works; the address is simply the sender's.

### 3.5 Delivery settings
- **Areas:** the cities and districts the shop delivers to. This replaces the fixed HCM/HN list, and an e-gift-only shop has none.
- **Windows and fees:** time windows per day (e.g. 09–11, 14–16, 18–20) with a fee each, a same-day cut-off and the minimum lead time, plus days off.
- **Capacity:** an optional maximum number of orders per window, so a small florist isn't overbooked.
- **Used everywhere:** the slot picker, the agent's `get_delivery_slots`, and the delivery-area checks all read the shop's settings.

### 3.6 Sales and payouts (simulated in the demo)
- **What the shop sees:** sales per day, Giftie's commission, voucher costs, refunds, and the payout per period.
- **When money is paid out:** Giftie holds the payment and pays the shop after delivery (or after the e-gift is sent), minus commission and that shop's voucher discounts.

## 4. Admin portal (extends today's `/admin`)
- **Dashboard:** today's view-only overview (SPEC §5.22), plus per-shop numbers: orders, acceptance and on-time delivery rate, failed deliveries, rating.
- **Users:** search, open a user (with a reason, audited), disable or enable.
- **Partners:** create and invite, edit details, suspend or reactivate, and see each shop's products, vouchers and orders.
- **Review queue:** new or changed products and vouchers, approved or rejected with a reason; the shop is notified either way. There's a checklist (price sanity, category, prohibited items, injection text in descriptions).
- **Giftie vouchers:** platform-wide vouchers, funded by Giftie.
- **Disputes:** failed deliveries and refund requests, with a full or partial refund (through the PaymentProvider, so the ledger stays consistent).
- **Audit log:** every admin and partner action that changes something (who, what, when, why).

## 5. What changes for users and the agent
- **Catalog:** only active products of active shops. Search, gift cards, the agent and the evals work as today.
- **Cart from several shops:** in the first version, **one shop per order**: items from two shops become two orders, each with its own approval card (see §9.3). Later: one order, one payment, one approval card, split into **one shipment per shop**, each with its own slot, delivery fee, status and timeline.
- **Vouchers:** a shop voucher discounts only that shop's items (as `scope.merchant` does today), and Giftie vouchers apply to the whole order.
- **Slots:** from the shop's windows. If two shops in one order can't share a slot, each shipment gets its own pick.
- **Failed deliveries and refunds** reach the user as inbox items with reschedule or refund choices.
- **Group-fund purchases and company bulk orders** become orders like any other, routed to each shop.

## 6. Data model changes (sketch)

| New / changed | Fields |
|---|---|
| **Partner** (new) | id, name, category, contact, status (invited / active / suspended), commission %, payout details, delivery settings |
| **PartnerMember** (new) | partnerId, userId, role (owner / staff) |
| **Product** | + partnerId (replaces the `merchant` text), status, stock, review notes, version |
| **Voucher** | + ownerType (partner / giftie), partnerId, status, budget, usedCount, perUserLimit, startsAt |
| **Shipment** (new) | id, orderId, partnerId, items, slot, address, status, statusHistory, proofPhotoUrl, failReason |
| **Order** | + shipments[]; status derived from its shipments |
| **Redemption** (new) | voucherId, orderId, userId, discount, at |
| **AuditLog** (new) | actorId, actorRole, action, target, reason, at |

DynamoDB keys: `PARTNER#<id>` partitions for products, vouchers, members, settings and shipments. A GSI on partnerId gives the shop's order queue, and another on status gives the review queue.

## 7. API sketch
- **Partner** (group `partner` + membership check): `GET/POST/PATCH /partner/products`, `/partner/vouchers`, `GET /partner/redemptions`, `GET /partner/shipments?status=`, `POST /partner/shipments/:id/{accept,out,delivered,failed}`, `GET/PUT /partner/delivery-settings`, `GET /partner/payouts`, `POST /partner/members`.
- **Admin** (group `admin`): `GET /admin/overview` (exists), `GET/POST /admin/partners`, `POST /admin/partners/:id/{suspend,activate}`, `POST /admin/accounts/:id/{disable,enable}`, `GET /admin/review`, `POST /admin/review/:id/{approve,reject}`, `POST /admin/refunds`, `GET /admin/audit`.
- **Shops with their own systems:** for shops that integrate rather than use the portal, the same shipment updates come in through a signed webhook API (later).

## 8. Build order (when it's built)
1. **Partner records and roles:** admin creates and invites shops; seed shops become Partner records; `merchant` → `partnerId`.
2. **Products and the review queue:** the portal's product pages, plus approve or reject in admin.
3. **Shipments:** split orders per shop, the shop's order queue and status updates; retire the simulated courier.
4. **Delivery settings:** shop areas, windows and fees drive the slot picker and the agent.
5. **Vouchers, redemptions and budgets.**
6. **Payouts, disputes and refunds, and the audit log.**

Each step keeps the eval suite green: the agent's tools change underneath, not its behaviour.

## 9. Open questions (with recommended answers)

The rates and time limits below are suggested starting points for the pitch and the first version, not market research; adjust them once real shops are signed.

### 9.1 Commission model
*Question: per shop or per category, and is it charged on the voucher discount too?*

**Recommendation: a rate per category, with a per-shop override, charged on what the customer actually paid for the shop's items.**
- **Default rates by category:** for example, e-gifts and vouchers 8% (no delivery work for Giftie to support), flowers, cakes and physical gifts 12%, experiences 15%. An admin can set a different rate for a shop (a launch partner, a big brand).
- **Shop vouchers:** commission is charged on the price after the shop's own voucher. The shop chose to give the discount, and charging on the full price would make shops avoid vouchers.
- **Giftie vouchers:** commission is charged on the price before the Giftie voucher. Giftie pays for its own voucher, so the shop shouldn't earn less because of it.
- **Delivery fees** pass through to the shop with no commission, since the shop does the delivery.
- **Worked example:** a 500,000₫ cake, minus a 50,000₫ shop voucher, plus a 20,000₫ delivery fee. Commission is 12% × 450,000₫ = 54,000₫, and the shop receives 450,000 − 54,000 + 20,000 = 416,000₫.

### 9.2 Acceptance window and penalties
*Question: what happens to shops that often miss it?*

**Recommendation: a short acceptance window, automatic refunds for the user, and penalties based on ranking rather than fines.**
- **Window:** 30 minutes during the shop's opening hours, and always at least 2 hours before the slot starts. An order paid outside opening hours waits until opening.
- **Missed window:** the order is auto-cancelled and fully refunded, and Giftie immediately offers the user similar gifts from other shops that can still make the slot. The user never waits on a silent shop.
- **Tracked per shop over 30 days:** acceptance rate, on-time delivery rate and failed deliveries, shown to the shop in the portal and to admins on the dashboard.
- **Consequences, in steps:**
  - below 90% acceptance: a warning in the portal
  - below 80%: the shop's products rank lower in search and the agent's suggestions
  - below 70%, or 3 failed deliveries in a week: an admin review, and possibly a temporary pause
- **No money fines at first:** they're hard to justify with few shops, and lower ranking already hurts a shop's sales.

### 9.3 Mixed carts
*Question: should an order with physical items from two shops be allowed, or limited to one shop per order at first?*

**Recommendation: one shop per order in the first version; split shipments (§5) in a later version.**
- Almost every gift is one item from one shop, so the limit rarely matters.
- One shop per order keeps the order states, the delivery slot, refunds and payouts simple: one order equals one shipment equals one payout line.
- **If a user picks items from two shops,** Giftie prepares **two orders, each with its own approval card**. The agent says so in one sentence ("Hai món từ hai cửa hàng nên mình tách thành hai đơn" — "Two items from two shops, so I've split them into two orders").
- **Group funds:** a plan's items must come from one shop. `create_group_fund` checks this.
- Move to one order with several shipments when the data shows users regularly combine shops.

### 9.4 Stock
*Question: does stock reserve at approval or at payment, and what happens to a pending order when stock runs out?*

**Recommendation: no reservation; check stock when the approval card is created, and take it at payment in the same transaction.**
- **Approval card:** checks that stock is available and shows "Chỉ còn 2" (only 2 left) when it's low. Nothing is held, because gifts sell slowly and holding stock for unpaid orders would block other buyers.
- **Payment:** the stock decrease is one more conditional write in the payment transaction (`stock >= quantity`), next to the balance and ledger writes (SPEC M4). If it fails, payment is refused with `out_of_stock`, no money moves, and the agent offers similar gifts.
- **Pending orders:** re-checked at payment like prices are today (SPEC M2), so an order whose stock ran out simply can't be paid.
- **Unlimited products** (e-gift codes from a pool, made-to-order cakes) skip the check.
- **After payment,** if the shop can't fulfil the order, it rejects it from the order queue. That means a full refund, and it counts against the shop's acceptance rate.

### 9.5 Printed cards
*Question: does the shop print the card and include it in the parcel, or is it digital only?*

**Recommendation: digital by default, with printing as an option a shop can turn on.**
- **Every gift gets the digital card:** the `/c/:slug` link with the envelope animation, plus the gift email. It always works, costs the shop nothing, and can be edited until delivery.
- **Shops can turn on "In thiệp kèm quà"** (print the card with the gift). The order then includes a print-ready card (PDF, A6) with a QR code linking to the digital card, and the sender sees "Thiệp in kèm quà" at checkout.
- Florists and bakeries already include cards, so this fits how they work. The QR keeps the animated card and any money transfer reachable.
- **A card edited after the shop has printed it** updates only the digital version. The order shows "đã in" (printed) so the sender knows.

### 9.6 Partner payments
*Question: real payouts need MoMo merchant accounts and KYC for each shop.*

**Decision (Khôi): simulated payment using our wallet.**

**Recommendation for the demo:** each shop gets a **simulated partner wallet** with its own ledger, reusing today's `PaymentProvider` and ledger code (SPEC M4, M8).
- **Payout:** when an order is delivered (or the e-gift is sent), the shop's wallet is credited with what it earns (§9.1 example: 416,000₫) and Giftie's commission is recorded as a separate ledger entry.
- **Refunds** (`refundOrder`, split by `src/lib/refund.ts`):
  - **Before delivery** (rejected, not accepted in time, failed delivery): the shop hasn't been paid, so the refund comes from the money Giftie holds and the shop's wallet doesn't move.
  - **After delivery**, all or part: the shop gives back its share in proportion to what it was paid for the order, and Giftie returns its commission on the rest. Partial refunds are counted on the running total, so they add up to exactly the shop's share. If Giftie's vouchers paid the shop more than the user did, a full refund returns that to Giftie too.
  - **Who starts it:** the shop from its order queue (a wrong or damaged gift; reason required; always the shop pays its part); an admin from Disputes, which lists failed deliveries and orders delivered in the last 60 days, and can choose **shop** (default) or **Giftie pays it all** (Giftie's fault, goodwill); the user only for a failed delivery.
  - **One transaction:** the user's credit, the order's `refundedAmount` and `refundedByShop`, the inbox item and the shop's wallet debit commit together, conditional on the order's status and refund total, so a refund can't half-happen or run twice. The shop's ledger shows each refund with the customer's amount and its own part.
  - **Money check:** an order's `refundedAmount` equals its refund credits, a shop never gives back more than its share, and never anything for an order it wasn't paid for.
- **Holding period:** a delivered order's share is held for 7 days (`PAYOUT_HOLD_DAYS`) before it can be withdrawn, so a refund after delivery is taken from money the shop still has (SPEC §9.4.11).
- **Portal:** a "Rút tiền" (withdraw) button simulates a weekly payout to the shop's bank account. It's only a ledger entry, and no real money moves.
- **Money check:** `checkMoney` (SPEC §7) is extended so that, for every order, the user's payment = the shop's credit + Giftie's commission + Giftie-funded discounts. It runs on the admin dashboard like today.

**For production:** MoMo merchant accounts ("MoMo for Business") with KYC for each shop, payouts on a schedule (e.g. weekly, 7 days after delivery, leaving time for disputes), and invoices for the commission.
