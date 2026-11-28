# Giftie — An AI Gifting Agent Inside Your Wallet

> **One-liner:** Tell it who, when, and how much. Giftie remembers the occasion, plans the gift, finds the best voucher deal, collects money from friends if it's a group gift, writes the card, schedules delivery, and only asks you for one tap to approve.

- **Theme:** AI Assistant (primary) + Anti-Scam (secondary, via payment guardrails and the gift/voucher scam-link checker)
- **Target users:**
  1. **Individuals:** young working adults (22–35) in Vietnam who regularly give gifts to family, partners, friends, and colleagues
  2. **Teams / HR operations (B2B):** office teams and HR staff who organize group gifts, birthday gifts, and Tết gifts for employees or clients
- **Cloud:** AWS (Bedrock agent + serverless tools)

---

## 1. Problem

Gifting in Vietnam is frequent, social, and stressful:

- **Many occasions:** Tết (lì xì), Valentine's, 8/3, 20/10, 20/11, birthdays, weddings, housewarmings, farewell parties. It's easy to forget one, and expensive to remember them all at once.
- **Decision fatigue:** "What should I buy for my mom / boss / girlfriend with 500k?" People search across many apps, ask friends, and still end up buying something generic at the last minute.
- **Group gifting is messy:** someone has to pick the gift, chase every colleague for their share over chat, keep track of who has paid, advance the money, and then place the order. This happens in almost every office, every month.
- **Money is left on the table:** vouchers, cashback, and free-delivery deals exist, but users don't combine them well.
- **Gift-themed scams:** fake "you received a gift, click to claim" links and fake voucher pages target exactly this behavior.

**Today's tools only cover parts of the problem.** E-commerce apps recommend products, chatbots suggest ideas, and chat groups handle the coordination. Nothing takes care of the whole job from start to finish, *including the money*.

## 2. Solution

Giftie is an **AI agent** (not just a chatbot) that carries out the full gifting workflow inside the e-wallet. It does each step itself and asks the user for approval only at the moment money is spent.

### Core flow (the demo's "wow" moment)

```
User: "Mom's birthday is this Friday, budget around 500k, she likes tea and plants."

Agent:
 1. Recalls recipient profile (Mom: likes tea, lives in District 7, last year got a scarf)
 2. Searches partner catalog → 3 gift options within budget
 3. Optimizes vouchers → "Option B + voucher X + free-ship = 455k (save 45k)"
 4. Drafts a card message in the user's tone (editable)
 5. Picks a delivery slot: Friday 9–11am via partner courier
 6. Shows a single confirmation card → user taps Approve (with PIN/biometric)
 7. Pays, schedules delivery, sends the e-card on time
 8. Saves the occasion → reminds the user 7 days before next year
```

### Key features

| # | Feature | What the agent does | Why it matters |
|---|---|---|---|
| 1 | **Occasion memory & calendar** | Stores recipients, relationships, preferences, past gifts, and dates; sends early reminders | Users never forget an occasion, and it brings them back to the app regularly |
| 2 | **Plan & buy for you** | Comes up with gift ideas → checks the catalog → books delivery → pays | Covers the "acts on the user's behalf" requirement in the brief |
| 3 | **Group gifting** | Creates a shared fund, sends payment requests, tracks who has paid, nudges anyone late, buys the gift automatically once the target is reached, refunds any surplus | The most fintech-specific feature, spreads naturally between users, and solves a real office pain |
| 4 | **Voucher & cashback optimizer** | Finds the cheapest combination of vouchers, cashback, and shipping deals | Gives users savings they can measure, and gives the pitch a concrete metric |
| 5 | **Personalized e-card** | Designs the card and, if the user wants, writes the message: plain wishes, a poem (e.g. lục bát), or a funny verse, in Vietnamese or English; attaches the card to the money or gift (see §2.1) | Makes the gift feel personal, and gives the demo a moment people will share |
| 6 | **Gifting budget insight** | "November has 3 occasions, ~1.2M expected" and warns before the user overspends | Links gifting to personal finance management |
| 7 | **Safe-gift guardrails** | Spending caps, an approval step before every payment, recipient verification, and warnings about suspicious gift or voucher links | Builds trust, makes the agent safe enough to handle money, and earns the second theme (Anti-Scam) |

### 2.1 E-card studio

The agent always builds the card. Writing the message is **optional**: the user chooses how much of it the AI does.

**Message modes**

| Mode | What happens |
|---|---|
| ✍️ **Write my own** | The user types the message; the AI only places it on the card (it can offer to fix spelling) |
| ✨ **Polish mine** | The user writes a rough draft, e.g. "chúc mẹ sinh nhật vui, khỏe"; the AI rewrites it to sound warmer or more fluent while keeping the meaning |
| 🤖 **Write it for me** | The AI writes the message from scratch, using the recipient's profile and the occasion |

**Styles for "Write it for me" and "Polish mine"**
- 💐 **Heartfelt wishes**: short, sincere words
- 📜 **Poem**: lục bát (6-8), 4-word or 5-word Vietnamese verse, or a free-verse poem in English
- 🧧 **Tết couplet (câu đối)**: two parallel lines for Lunar New Year
- 😄 **Funny / playful**: for close friends and colleagues
- 🎩 **Formal**: for a boss, client, or teacher (20/11)
- 💌 **Romantic**: for a partner (Valentine's, 20/10, anniversaries)

The user can also adjust: length (short / medium), language (VI / EN / bilingual), and "include a memory" (e.g. "mention our Đà Lạt trip").

**How the agent writes**
1. **Context:** recipient profile (relationship, interests, shared memories), occasion, gift chosen, the user's past messages (to match their tone), and last year's card (so it doesn't repeat itself)
2. **Generate 3 options** in the chosen style so the user can pick, then refine ("shorter", "funnier", "add her name")
3. **Check its own output.** Vietnamese poetry forms have strict rules that LLMs often break, so a deterministic Lambda checks:
   - syllable count per line (lục bát = 6 then 8; Vietnamese syllables are separated by spaces, so counting is simple)
   - rhyme position (the last syllable of the 6-word line rhymes with the 6th syllable of the 8-word line)
   - if a check fails, the agent regenerates it automatically (at most 2 retries) before showing it to the user
4. **Safety:** Bedrock Guardrails filter inappropriate content; names and facts come only from the profile, never invented

**Card visuals**
- The background is picked from curated templates per occasion, or generated by an image model on Bedrock to match the recipient's interests (only if an image model is available on the contest account)
- **The text is always laid over the image with HTML/canvas**, never drawn by the image model, because image models still render Vietnamese diacritics badly. Use a Vietnamese-friendly font such as Be Vietnam Pro
- Output: an animated web card (opened from a link or a notification) plus a PNG to download

**Group cards:** each contributor can write their own line, or let the AI write it, and the agent combines everyone's lines into one card with a consistent tone.

**Demo moment:** "Write a lục bát poem for Mom, who loves tea" → 3 poems appear → the user picks one → it's laid out on a card → attached to the gift.

### B2B mode — "Giftie for Teams"
- HR uploads a staff list (name, birthday, department) → the agent reminds HR before each occasion, suggests gifts within the company policy budget, and places orders in bulk
- Supports Tết gift campaigns for employees or clients: one approval covers many deliveries
- Monthly report on gifting spend per team

## 3. What makes it different (Creativity)

| | Chatbots (e.g. ChatGPT) | E-commerce apps | Chat groups (Zalo/Messenger) | **Giftie** |
|---|---|---|---|---|
| Suggests gift ideas | ✅ | ✅ | ❌ | ✅ |
| Remembers people & occasions | ❌ | ❌ | ❌ | ✅ |
| Executes purchase + delivery | ❌ | Manual | ❌ | ✅ (one approval) |
| Collects group money | ❌ | ❌ | Manual | ✅ automated |
| Optimizes vouchers across services | ❌ | Own shop only | ❌ | ✅ across the ecosystem |
| Payment safety guardrails | ❌ | Partial | ❌ | ✅ |

**Positioning:** most tools only *recommend* a gift. Giftie *takes care of the whole job*, money included, and that is only possible inside a wallet.

## 4. Potential Impact

- **Users:** in Vietnam, almost everyone with a smartphone gives gifts several times a year, and every office team runs group gifts.
- **Frequency:** the occasion calendar plus group gifting turns a once-in-a-while purchase into a monthly habit.
- **For the wallet:**
  - more transactions and money flowing through the wallet (gift purchases, contributions, cards with money)
  - more vouchers redeemed by partners
  - new users brought in by group gifting (whoever is asked to chip in has to join)
- **For partners/merchants:** customers who intend to buy, matched to the right occasion; a new sales channel for gift shops, flower shops, and F&B vouchers
- **B2B revenue:** subscription or a fee per order for corporate gifting
- **Scalability:** serverless on AWS; the agent's tools are plain APIs, so new partners can be added without changing the agent

> ⚠️ Before the pitch, replace these qualitative claims with real numbers from public sources (market size, wallet user base, gift seasons). Don't invent figures.

## 5. Architecture (AWS)

```
[PWA / Mobile web (React) on Amplify Hosting]  ← judges open a link, log in with a demo account
          │
   Cognito user pool (auth) · Lambda Function URLs (JWT checked in code)
          │
   Agent Lambda — Bedrock Converse tool loop (Amazon Nova), streamed to the app
          │  tool calls
   ┌──────┼───────────┬──────────────┬───────────────┬──────────────┐
   ▼      ▼           ▼              ▼               ▼              ▼
recipient catalog   voucher       group-fund      delivery       payment
memory    search    optimizer     (create/track)  scheduler      (sandbox)
(DynamoDB)(DynamoDB  (Lambda)     (Lambda+DynamoDB)(EventBridge  (MoMo payment
          + LLM rank)                              rule → jobs)  sandbox if allowed)
          │
   Guardrails: Bedrock Guardrails + spending-cap & approval check in Lambda
   Notifications: in-app inbox (+ web push where supported) for reminders and contribution requests
   Observability: CloudWatch + agent trace log (shown in demo)
```

**Design principles**
- **Human in the loop:** the agent can plan freely, but every money movement needs explicit user approval
- **Tools are deterministic:** the AI decides *what* to do; Lambda functions enforce prices, caps, and payment rules
- **Explainable:** show the agent's plan and tool calls in a collapsible "How I did this" panel
- **Honest mocks:** partner catalog, vouchers, and courier data are realistic seeded mocks, clearly labeled as such in the README; use the real payment sandbox where its terms allow

## 6. MVP Scope (for the contest)

**Must-have (fully working end to end):**
1. Log in with a demo account → onboarding: add 3–5 recipients with occasions
2. Chat or voice request → agent plans the gift → voucher optimization → card (message written by the user or the AI: wishes / poem / funny, plus template backgrounds) → approve → (sandbox) payment → delivery scheduled
3. Group gifting: create a fund, share a link, simulated contributions from teammates, automatic purchase once the target is reached
4. Occasion calendar + reminder

**Nice-to-have:**
- Budget insight widget
- AI-generated card backgrounds (templates are the fallback)
- Combined group card from several contributors
- Suspicious gift-link checker (paste a link → risk verdict)
- B2B HR dashboard (bulk order)

**Out of scope:** real partner integrations, native app store builds, real money.

## 7. Trust, Safety & Privacy

- Every payment requires approval with PIN/biometric; per-transaction and monthly caps
- The agent cannot add new payees without the user confirming them
- Prompt-injection defense: product and voucher text from the catalog is treated as data, never as instructions
- Personal data (birthdays, relationships, preferences) is stored only with consent, can be deleted any time, and handling follows Vietnam's personal data protection decree (Decree 13/2023)
- Anti-scam: warns about gift or voucher links from unknown sources and about requests that pressure the user ("claim within 5 minutes")

## 8. Pitch Plan

**Deck (≤10 slides)**
1. Hook: "Every month your office collects money for a gift, and someone always gets stuck chasing people"
2. Problem (occasions, decision fatigue, group money, scams)
3. Solution: Giftie in one sentence + core flow
4. Live product screenshots
5. Group gifting (the fintech feature that sets us apart)
6. Why only a wallet can do this (comparison table)
7. Architecture on AWS + guardrails
8. Impact & business model (B2C + B2B)
9. Roadmap (real partner APIs, B2B, more occasions and locales)
10. Team + call to action

**Video (≤3 min)**
- 0:00–0:20 Problem in one relatable scene
- 0:20–1:30 Core flow live: one request → paid & scheduled
- 1:30–2:20 Group gifting live: fund → contributions → automatic purchase
- 2:20–2:45 Guardrails: blocked over-budget payment / suspicious link warning
- 2:45–3:00 Impact + tagline

**User guide (1 A4 page):** link, demo account, 3 suggested test scenarios

## 9. Open Questions for the Team

- [x] Final product name: **Giftie**
- [ ] Do the MoMo developer sandbox's terms allow using it in the demo?
- [x] Which LLM on Bedrock to use: **Amazon Nova** (the contest account only allows Nova from Lambdas); exact model picked by testing Vietnamese quality (PLAN.md B0.2)
- [ ] Which partner categories to mock (flowers, cakes, coffee vouchers, e-gift cards)?
- [ ] Do we pitch B2B in the final round, or keep it as roadmap?
