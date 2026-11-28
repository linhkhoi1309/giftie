# Giftie

An AI gifting agent inside your wallet. Built for the MoMo Tech Contest 2026.
Product idea: `../IDEA.md` · UX: `../DESIGN.md` · Build plan: `../PLAN.md`.

## Run locally

Requirements: Node 22+.

```bash
npm install
cp .env.example .env.local   # optional: leave empty to run against MSW mocks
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
   bash infra/demo-users.sh   # create/reset the 3 demo logins (khoi, lan, hung) from src/shared/demo-accounts.json
   bash infra/deploy.sh [fn]  # bundle + upload Lambda code (all, or one, e.g. api)
   bash infra/seed.sh [user]  # catalog + reset demo accounts to seed/personas.md (all, or one); idempotent
   bash infra/smoke-agent.sh [user] [msg]  # chat with the live agent Lambda and print the streamed events
   bash infra/smoke-api.sh [user]  # call the live api as a demo user and check every route (cleans up after itself)
   bash infra/try-lucbat.sh [n]    # write real lục bát cards with Nova for 8 persona recipients (no deploy) → ~/lucbat-results.txt
   bash infra/deploy-web.sh   # build the PWA and publish it to Amplify Hosting
   ```
Only one person should deploy at a time. The scripts refuse to run against any account other than the contest one.

## Tech stack

- Frontend: Vite, React 19, TypeScript, Tailwind CSS 4, vite-plugin-pwa, React Router, TanStack Query, react-i18next, MSW (mocks), `aws-amplify` (Cognito auth only); hosted on Amplify Hosting
- Backend: AWS Lambda (Node 22) behind Lambda Function URLs, DynamoDB (single table), Cognito user pool, EventBridge rule → job worker
- AI: Amazon Bedrock — Amazon Nova 2 Lite (agent, card writing), Nova Micro (fast sub-tasks); see `backend/shared/models.ts`

## Project layout

```
backend/            Lambdas (agent, api, worker, share-meta) + shared config
infra/              CloudShell scripts: setup, deploy, seed
src/shared/         contracts shared by the PWA and the agent Lambda
src/features.ts     feature flags for P1/P2 features
src/i18n/           Vietnamese + English strings
seed/               demo data (catalog, vouchers, personas)
evals/              agent test prompts
```

## Assets, open-source libraries and AI tools

_To be completed before submission (required by the contest README rules)._

- `backend/shared/rhymes.json` (rhyme dictionary for lục bát) is derived from [phamson02/vietnamese-poetry-corpus](https://huggingface.co/datasets/phamson02/vietnamese-poetry-corpus) (CC-BY-4.0, from thivien.net) by `scripts/build-rhymes.mjs`: per rhyme, the thanh bằng words most used in rhyme positions. No poem text is shipped.

## What is mocked

_To be completed: partner catalog, vouchers, couriers, and (if the sandbox is not used) the wallet._
