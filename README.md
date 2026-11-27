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

## Tech stack

- Frontend: Vite, React 19, TypeScript, Tailwind CSS 4, vite-plugin-pwa, React Router, TanStack Query, react-i18next, MSW (mocks), `aws-amplify` (Cognito auth only); hosted on Amplify Hosting
- Backend: AWS Lambda (Node 22) behind Lambda Function URLs, DynamoDB (single table), Cognito user pool, EventBridge rule → job worker
- AI: Amazon Bedrock — Amazon Nova Pro (agent, card writing), Nova Lite (fast sub-tasks), Nova Canvas (card backgrounds); see `backend/shared/models.ts`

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

## What is mocked

_To be completed: partner catalog, vouchers, couriers, and (if the sandbox is not used) the wallet._
