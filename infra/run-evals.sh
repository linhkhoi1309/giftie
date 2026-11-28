#!/bin/bash
# Agent evals (PLAN.md §9, B3.1): runs evals/cases.json through the real preflight + tool loop on Nova against the
# live table, as this CloudShell user. Each case resets its persona; all are reset again at the end.
# Usage (CloudShell, repo root):
#   bash infra/run-evals.sh                       # all cases (~5 min)
#   bash infra/run-evals.sh scam-link otp-masked  # some cases
# Full transcripts go to /tmp/giftie-evals-*.json. Exit code 1 if any case fails: run it before every agent deploy.
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

(cd backend && npm install --no-audit --no-fund --silent && node build.mjs evals && EVAL_CASES=../evals/cases.json TABLE_NAME=$TABLE_NAME node dist/evals-cli.mjs "$@")
