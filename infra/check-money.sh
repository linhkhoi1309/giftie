#!/bin/bash
# Money consistency check (PLAN.md §9, B4.12): for each demo user (or the ones given), the ledger is a chain ending
# at the wallet balance, every paid order has exactly one debit, and every group fund ends ordered or refunded.
# Usage (CloudShell, repo root): bash infra/check-money.sh [khoi lan hung]
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

(cd backend && npm install --no-audit --no-fund --silent && node build.mjs money && TABLE_NAME=$TABLE_NAME node dist/money-cli.mjs "$@")
