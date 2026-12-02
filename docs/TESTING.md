# Giftie: test plan and results

How Giftie is tested before the judges get it, and what the last run found. Every check traces to a rule id of
`docs/SPEC.md` §9, so a failing check names the rule it breaks.

| Technique | What it covers | Where | How to run |
|---|---|---|---|
| Domain testing (boundary values, equivalence classes) | Every input limit of §9.2 (D1–D26): the value on each side of each boundary, wrong types, impossible dates, case and whitespace | `backend/shared/specRules.test.ts` (validators, PIN, dates); `infra/test-api.mjs` (the same limits through the deployed routes) | `npx vitest run`; `bash infra/test-api.sh` |
| State transition testing | Order states (§9.3.1, every from→to pair, 8 × 8), funds (§9.3.2), product and offer review (§9.3.3), shop status (§9.3.4), PIN lockout (§9.3.5) | unit: the full transition matrix; live: each shop action from each state, invalid moves, a complete order life (pending → paid → scheduled → out → failed → rescheduled → delivered → partly refunded → refunded) | both |
| Decision table testing | Payout holding period (§9.4.11), payment checks in order (§9.4.1), voucher combination (§9.4.2), voucher state (§9.4.3), promo codes (§9.4.4), delivery eligibility (§9.4.5), refunds (§9.4.6), settlement (§9.4.7), top-up (§9.4.8), shop actions (§9.4.9), deleting a person (§9.4.10) | one test per table row | both |
| Permission testing | The role matrix of §9.1 (anonymous, user, staff, owner, admin; disabled accounts; suspended shops) | `infra/test-api.mjs` P0–P5 | `bash infra/test-api.sh` |
| Money invariants | I1–I6 (§9.5) after every run, on what the tests did | `infra/check-money.sh`, called by `test-api.sh` before and after clean-up | `bash infra/check-money.sh` |
| Usability testing | §9.6 U1–U7: heuristic review (Nielsen's 10) and task walkthroughs on the live site, plus an automated audit of every screen at 360 px: horizontal overflow, tap targets < 40 px, controls without a name, raw translation keys; and a static check that vi and en have the same keys and every key used exists | live site (browser), `src/i18n` | see §4 |
| Agent end-to-end | 28 conversations on real Nova (`evals/cases.json`) | `infra/run-evals.sh` | `PROMPT_CACHE=on bash infra/run-evals.sh` |
| Regression | All of the above after every fix; 345 unit tests in 36 files | | `npx vitest run` |

## 1. Automation

- **Unit (`npx vitest run`)**: pure rules, fast, no AWS. `backend/shared/specRules.test.ts` is written from §9 rule ids; the older suites (orders, vouchers, partners, funds, payment, slots, pin, people, refund, seed, router, agent tools and loop) keep their coverage.
- **Live API (`bash infra/test-api.sh`, CloudShell)**: black-box against the deployed api, signed in as the demo accounts. It reseeds them first, makes `lan` an admin for the run, creates a throwaway shop owned by `hung` (so no real shop or user is touched), runs about 150 checks, runs the money check on what it did, then cleans up (admin group, memberships, the test shop and its products and offers, a reseed) and runs the money check again. The clean-up list is saved after every step, and left-over `qa-shop-*` data from a stopped run is swept.
- **Agent evals (`infra/run-evals.sh`)**: required before every agent deploy (SPEC §7).

## 2. Test cases by technique

### 2.1 Domain testing (boundary values)

| Rule | Below / invalid | On the boundary (valid) | Above / invalid |
|---|---|---|---|
| D1 PIN | 5 digits, a letter, a number type | 6 digits | 7 digits |
| D2 new PIN | — | 482913, 112233, 123457 | 111111, 123456, 987654, 012345 (trivial) |
| D3 name | empty, spaces | 40 chars | 41 chars |
| D4 caps | −1, 1.5, "100" | 0 and 50,000,000 | 50,000,001 |
| D5 person | empty relationship | name 60 | name 61 |
| D6 dates | 2026-02-30, 2026-02-29, 2026-13-01, 2026-04-31, 30/11/2026, 2026-1-5 | 2028-02-29 (leap) | — |
| D7 email | a@b | stored lower-case | — |
| D8 interests | an empty item | 20 items | 21 items |
| D9 occasion | reminder −1 | reminder 0 and 60 | reminder 61, title 81, type "xmas" |
| D12 top-up | 9,999 | 10,000; filling to exactly 20,000,000 | 2,000,001; 15,000 (step); +10,000 over the balance cap |
| D13 code | — | case-insensitive | 21 chars |
| D14 contribution | 9,999 | 10,000 | name 41; the organizer's name |
| D15 fund max price | 9,999 | 10,000 | — |
| D16 quote | 0 items | quantity 3 | quantity 4; two shops |
| D17 card message | — | 1000 | 1001 |
| D18 product | price 9,999 | — | name 81; area outside the shop |
| D19 offer code | "AB", "HOA-10" | 3–20 letters/digits | an existing code |
| D20 percent | — | 90 | 91 |
| D22 settings | window 10:00–09:00 | leadDays 1 | leadDays 15; fee 500,001 |
| D23 refund amount | — | 1,000 – left | more than left → capped; 0 left → 409 |
| 9.4.1 caps | — | equal to each cap | one đồng over each cap |
| 9.4.2 min spend | 399,999 | 400,000 | — |
| 9.4.5 lead time | a slot inside the notice (also sent directly) | the first day after the notice | > 31 days |

### 2.2 State transition testing

- **Orders**: the unit test walks all 64 from→to pairs: the 13 allowed moves pass, the other 51 throw. The live test drives real orders through the shop and user actions: accept on a pending order (409), cancel twice (409), pay a cancelled order (409), pay twice (409), "out" before accepting (409), accept twice (409), reschedule from failed, user refund when not failed (409), deliver a refunded order (409), refund a refunded order (409), and admin refunding an order that is out for delivery.
- **Review**: product and offer `pending → active → paused → active`, pausing twice (409), a pending or paused offer's code (unknown / paused).
- **Shop**: `invited → active` on the first portal visit; `active → suspended → active` with what a suspended shop can and can't do.
- **PIN**: 4 wrong → still open; 5th → locked (429); the right PIN while locked → 429; reset → open.

### 2.3 Decision tables

Each row of §9.4.1–9.4.10 is one test case (unit, and live where it needs the real system). Examples: the payment table with all three caps broken returns the first one; the voucher-state table checks the order of the conditions (an expired voucher the user also used is "expired"); the refund split covers unsettled, settled shop-pays, settled Giftie-pays, partial steps adding up exactly, and a Giftie-subsidised order.

## 3. Results of the last run (2/12/2026)

| Suite | Result |
|---|---|
| Unit tests | 345 / 345 pass |
| Live API tests (`infra/test-api.sh`) | 169 / 169 pass (the first run found #7–#9 and stopped on a test bug, both fixed) |
| Money check after the tests and after clean-up | Money adds up |
| Agent evals (28 conversations on Nova) | 28 / 28 pass |
| Usability audit (13 screens at 360 px) | no horizontal overflow; no control without a name; no raw keys; vi/en keys identical; tap targets fixed (below) |

### 3.1 Bugs found and fixed

| # | Found by | Rule | Bug | Fix |
|---|---|---|---|---|
| 1 | Domain (unit) | D6 | `2026-02-30`, `2026-04-31` passed date validation (JavaScript rolls them over) | `isRealDate` in `src/lib/dates.ts`, used by the validator and the slot check |
| 2 | Domain (unit) | D2 | Trivial PINs (111111, 123456) were refused only by the app; the API accepted them | `isWeakPin` on the server, 400 `weak_pin` |
| 3 | Domain (unit) | 9.4.5 | Payment and checkout accepted a delivery slot inside a shop's lead time when the slot id was sent directly | `findSlot(…, leadDays)` in payment (`verifyQuote`), the Shop quote and the agent |
| 4 | State transition (unit) | O1 | Refunds moved `out_for_delivery → refunded`, a move missing from the state table | added to `NEXT_STATUS` |
| 5 | Decision table (unit) | 9.4.10 | A person whose delivery had failed (waiting for a new slot or refund) could be deleted | `failed` counts as in progress |
| 6 | Spec review | D11 | A card could be edited after its gift was delivered (the recipient may already have opened it) | 409 `card_locked` |
| 7 | Live API | 9.4.5 | A product an admin approved took up to 5 minutes to reach users (catalog cache) | cache 1 minute, like shops |
| 8 | Live API | D5 | `POST /recipients` required a kinship term, unlike the spec and the agent; the add form sent the person's name as the kinship term | optional, derived from a title in the name or the relationship |
| 9 | Live API | P5 | Staff could only be added by email, while shop owners can be usernames (the demo accounts) | email or username |
| 10 | Usability | U5 | Tap targets under 40 px: Home "See all", "Plan", "Plan within budget"; Settings sign out, language, address, replay intro; Calendar and Shop chips | `tap` utility (min 40 px) |
| 11 | Usability walkthrough | O5 | After a failed delivery and a new slot, the timeline kept "out for delivery" ticked; failures weren't shown | timeline per attempt, failures listed |
| 12 | Usability walkthrough | U3 | After a partial refund the user's refund button still showed the full total | shows what's left and what already came back |
| 13 | Walkthrough | 9.4.3 | A fully refunded order gave the voucher back to the user but not to the offer's count and budget | given back on a full refund |
| 14 | Walkthrough | R4 | Customer reschedules and refunds weren't in the audit log; an admin refund before delivery was logged as paid by the shop | audited as `user`; `order.refund.held` |
| 15 | Walkthrough | 9.4.3 | A shop's page listed vouchers that can't apply to it (a tea voucher on a flower shop) | filtered by the shop's categories |
| 16 | Domain (unit, new feature) | 9.4.11 | The holding period compared release times as text, so "…00Z" and "…00.000Z" (the same instant) disagreed at the boundary | compared as instants |

## 4. Usability testing

**Method.** A heuristic review against Nielsen's 10 heuristics and task walkthroughs on the live site (`main.d8s9jah4hvg2x.amplifyapp.com`) as a real user, a shop member and an admin, plus an automated audit run in the browser on every main screen inside a 360 px frame.

**Tasks walked through:** buy a gift in the Shop tab with a voucher and pay with the PIN; redeem a promo code (wrong, valid, repeated, used); top up the wallet; a shop accepts, sends out, fails, the customer picks a new time, fails again, the admin refunds part and the customer takes the rest; a shop refunds part of a delivered order; an admin reviews, suspends and refunds.

| Heuristic | Finding | Status |
|---|---|---|
| Visibility of system status | Order timeline, inbox items for every shop step, live price with vouchers, "already refunded" lines | ✅ (timeline fixed, #11) |
| Match with the real world | Vietnamese-first wording, ₫ amounts, delivery windows as shops use them | ✅ |
| User control and freedom | Cancel a pending order, new slot or refund after a failure, inline confirms with Cancel | ✅ |
| Consistency and standards | Same voucher rule everywhere (#13, #15), same refund form for shops and admins | ✅ |
| Error prevention | PIN for every money movement, caps checked before the PIN sheet, inline confirms for refunds, suspensions and disabling, amounts capped to what's left | ✅ |
| Recognise rather than recall | Saved people and addresses, slot grid, deals shown with their conditions | ✅ |
| Flexibility | The assistant or the Shop tab, promo codes or automatic vouchers | ✅ |
| Minimalist design | One primary action per sheet | ✅ |
| Help users recover from errors | Every error code has a translated message that says what to do (e.g. "Khung giờ này đã kín, chọn giờ khác") | ✅ |
| Help and documentation | Welcome carousel, help lines on the admin and partner tabs | ✅ |

**Audit (13 screens at 360 px):** no horizontal overflow; every button and field has an accessible name; no raw translation keys; Vietnamese and English have identical keys and every key in the code exists. Tap targets under 40 px were fixed (#10).

## 5. Known limits of the tests

- The agent is probabilistic: the evals pass, but a new conversation shape can still go off-script (SPEC §8). Money never depends on it.
- The live tests use the demo accounts and a throwaway shop; they don't load-test (10 concurrent Lambdas) or test real email delivery.
- Concurrency (two payments or refunds at once) is covered by conditional writes and unit tests of the write conditions, not by a parallel live test.
