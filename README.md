# Giftie

An AI gifting agent inside your wallet. Built for the MoMo Tech Contest 2026.
Product idea: `../IDEA.md` · UX: `../DESIGN.md` · Build plan: `../PLAN.md`.

## Run locally

Requirements: Node 22+, AWS CLI configured (`ap-southeast-1`).

```bash
npm install
npm run dev          # frontend at http://localhost:5173 (works with mocks before the backend exists)
npm run sandbox      # personal cloud backend; writes amplify_outputs.json (uses your AWS account)
npm test             # unit tests (Vitest)
npm run build        # production build
```

## Tech stack

- Frontend: Vite, React 19, TypeScript, Tailwind CSS 4, vite-plugin-pwa, React Router, TanStack Query, react-i18next, MSW (mocks)
- Backend: AWS Amplify Gen 2 (Cognito, AppSync/DynamoDB, Lambda), EventBridge Scheduler
- AI: Amazon Bedrock — Claude Sonnet 4.6 (agent, card writing), Claude Haiku 4.5 (fast sub-tasks), Stability Image Core (card backgrounds); see `amplify/shared/models.ts`

## Project layout

```
amplify/            backend (auth, data, functions, shared config)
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
