# Giftie

An AI gifting agent inside your e-wallet, built for the MoMo Tech Contest 2026 (agentic AI track). Say who the gift is
for and your budget; Giftie reads what it knows about them, finds gifts from partner shops, applies the best vouchers,
writes the card (even a lục bát poem), books delivery and asks for your approval once before any money moves. Shops get
a partner portal to accept and deliver orders; Giftie's team gets an admin console.

Idea, design and specification: `docs/IDEA.md`, `docs/DESIGN.md`, `docs/SPEC.md` (testable rules in §9), `docs/PARTNERS.md`.

## Try it

**https://main.d8s9jah4hvg2x.amplifyapp.com** (a PWA: open on a phone, or a desktop browser for the portals)

| Role | Sign in at | Account |
|---|---|---|
| User (wallet app + assistant) | `/login` | `user@giftie.demo` |
| Shop partner (Hoa Mộc Lan) | `/partner/login` | `shop@giftie.demo` |
| Admin | `/admin/login` | `admin@giftie.demo` |

The password and the demo wallet PIN are in `src/shared/demo-accounts.json` (public on purpose, for judges). Demo data
resets every night; Settings → "Reset demo data" resets the user account at any time. Money is simulated: no real
payments or deliveries.

## Run locally

Requirements: Node 22+.

```bash
npm install
cp .env.example .env.local   # optional: left as is, the app runs fully on local mocks (MSW), no AWS needed
npm run dev          # frontend at http://localhost:5173
npm test             # unit tests (Vitest)
npm run build        # production build
```

The backend runs on the contest AWS account, which only allows AWS commands from **CloudShell** (no CLI keys on laptops). Infra setup and Lambda deploys are scripts in `infra/`, run from CloudShell. See `../PLAN.md` §2.1.

| | URL |
|---|---|
| Web app | https://main.d8s9jah4hvg2x.amplifyapp.com |
| API (`giftie-api` Function URL) | https://ioz4disbkeqhsraypbfn5e46440ikfru.lambda-url.ap-southeast-1.on.aws (`/health`) |

## Deploy (CloudShell)

1. Get the code into CloudShell: `git archive --format=tar.gz -o giftie-$(git rev-parse --short HEAD).tar.gz HEAD` on your laptop, then CloudShell → Actions → Upload file. Name the archive after the commit: CloudShell refuses to overwrite an existing upload, and a reused name can silently leave the old archive in place. Or `git clone` with your own GitHub token.
2. Unpack into `/tmp` (the 1 GB home folder is too small for `node_modules`) and load Node 22 (replace `<sha>`):
   ```bash
   rm -rf /tmp/giftie && mkdir -p /tmp/giftie && tar -xzf ~/giftie-<sha>.tar.gz -C /tmp/giftie && cd /tmp/giftie
   source infra/node22.sh
   ```
3. Run what you need:
   ```bash
   bash infra/setup.sh        # create/update infra (idempotent); prints the VITE_* values
   bash infra/demo-users.sh   # create/reset the demo and judge logins from src/shared/demo-accounts.json
   bash infra/deploy.sh [fn]  # bundle + upload Lambda code (all, or one, e.g. api)
   bash infra/seed.sh [user]  # catalog + reset demo accounts to seed/personas.md (all, or one); idempotent
   bash infra/smoke-agent.sh [user] [msg]  # chat with the live agent Lambda and print the streamed events
   bash infra/smoke-api.sh [user]  # call the live api as a demo user and check every route (cleans up after itself)
   bash infra/try-lucbat.sh [n]    # write real lục bát cards with Nova for 8 persona recipients (no deploy) → ~/lucbat-results.txt
   bash infra/deploy-web.sh   # build the PWA and publish it to Amplify Hosting
   bash infra/test-api.sh     # live API tests of SPEC §9 (174 checks) + money check; reseeds the demo accounts
   PROMPT_CACHE=on bash infra/run-evals.sh   # agent evals (28 cases) against Bedrock
   bash infra/check-money.sh  # every wallet, order and fund adds up
   bash infra/backup.sh status|snapshot|restore   # DynamoDB backups (PITR + snapshots)
   bash infra/prepare-judging.sh   # last step before judging: tidy data, checks, snapshot
   ```
Only one person should deploy at a time. The scripts refuse to run against any account other than the contest one.

## Tech stack

- Frontend: Vite, React 19, TypeScript, Tailwind CSS 4, vite-plugin-pwa, React Router, TanStack Query, react-i18next, MSW (mocks), `aws-amplify` (Cognito auth only); hosted on Amplify Hosting
- Backend: AWS Lambda (Node 22) behind Lambda Function URLs, DynamoDB (single table), Cognito user pool, EventBridge rule → job worker
- AI: Amazon Bedrock. Amazon Nova 2 Lite runs the agent (tool use, streaming) and writes cards; Nova Micro does fast
  sub-tasks; Bedrock Guardrails screen input. Prompt caching on the fixed system prompt. See `backend/shared/models.ts`
- Tests: Vitest (unit, 360+), `infra/test-api.mjs` (live API), `evals/` (agent behaviour)

## Project layout

```
backend/            Lambdas (agent, api, worker, share) + shared code; seed/ = demo data; scripts/ = CLIs
infra/              CloudShell scripts: setup, deploy, seed, tests, backups
src/shared/         contracts shared by the PWA and the agent Lambda
src/pages/          screens: wallet app, Partner.tsx (shop portal), Admin*.tsx (admin console)
src/i18n/           Vietnamese + English strings
docs/               idea, design, spec, partners, testing
evals/              agent eval cases
```

## Assets, open-source libraries and AI tools

**AI tools**
- **Amazon Bedrock** (in the product): Amazon Nova 2 Lite and Nova Micro for the agent and card writing; Bedrock
  Guardrails for input screening. Card background art was generated once with Stability AI Stable Image Control
  Sketch on Bedrock (`scripts/gen-backgrounds.mjs`).
- **Claude Code** (Anthropic), used while building: writing and reviewing code, tests and documentation.

**Open-source libraries** (all MIT unless noted)
- Frontend: React, React DOM, React Router, TanStack Query, i18next + react-i18next, aws-amplify (Cognito sign-in,
  Apache-2.0), qrcode.react (ISC), html-to-image, Tailwind CSS, vite-plugin-pwa, MSW
- Backend: AWS SDK for JavaScript v3 (Bedrock Runtime, DynamoDB; Apache-2.0), aws-jwt-verify (Apache-2.0)
- Tooling: Vite, TypeScript (Apache-2.0), esbuild, Vitest, oxlint, tsx

**Assets**
- Fonts: Be Vietnam Pro and Playfair Display via @fontsource (SIL Open Font License 1.1).
- `backend/shared/rhymes.json` (rhyme dictionary for lục bát) is derived from
  [phamson02/vietnamese-poetry-corpus](https://huggingface.co/datasets/phamson02/vietnamese-poetry-corpus)
  (CC-BY-4.0, from thivien.net) by `scripts/build-rhymes.mjs`: per rhyme, the thanh bằng words most used in rhyme
  positions. No poem text is shipped.
- Card templates (`src/assets/card-templates`) are original SVG art made by `scripts/gen-card-templates.mjs`;
  link-preview images (`public/og`) are rendered from them by `scripts/gen-og-images.mjs`.
- Product, shop, voucher and persona data are fictional, written for the demo (`backend/seed`).

## What is mocked

This is a working product on simulated money, not a MoMo integration:
- **Wallet and payments:** a simulated wallet in DynamoDB with a ledger; "top up" and the PIN are demo-only. No real
  money moves and no bank or MoMo API is called.
- **Partner shops and catalog:** fictional shops and products. Hoa Mộc Lan is run by hand in the partner portal; the
  other shops accept and deliver automatically on a timer so orders progress.
- **Delivery:** no courier integration; delivery steps are scheduled jobs (or the shop's own clicks).
- **Shop payouts:** "withdraw" records a simulated bank transfer.
- **Gift emails:** sent only if an email API key is configured; otherwise the app offers to share the card link.
