# Giftie — Roles: users, shop partners, admins (design)

Status: **design only**, not built (3/12/2026). Today the catalog, vouchers and courier are seed data, and the only roles are users and a view-only admin group (SPEC §5.22). This document describes how Giftie works once real shops run their own part of it.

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
- **Cart from several shops:** one order, one payment, one approval card, split into **one shipment per shop**. Each shipment has its own slot, delivery fee and status. Order detail shows each shipment's timeline.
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

## 9. Open questions
- **Commission model:** per shop or per category, and is it charged on the voucher discount too?
- **Acceptance window and penalties:** what happens to shops that often miss it?
- **Mixed carts:** should an order with physical items from two shops be allowed, or limited to one shop per order at first (simpler)?
- **Stock:** does it reserve at approval or at payment, and what happens to a pending order when stock runs out?
- **Printed cards:** does the shop print the card and include it in the parcel, or is it digital only?
- **Partner payments:** real payouts need MoMo merchant accounts and KYC for each shop.
