#!/bin/bash
# Seeds the catalog and resets demo accounts to their seeded state (PLAN.md §7, task B1.7). Idempotent.
# Usage (CloudShell, repo root, after infra/setup.sh):
#   bash infra/seed.sh            # catalog + khoi, lan, hung
#   bash infra/seed.sh lan        # catalog + one account
# Resetting an account deletes everything in it (orders, chats, funds it organises) and writes the persona again.
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

(cd backend && npm install --no-audit --no-fund --silent && node build.mjs seed && TABLE_NAME=$TABLE_NAME node dist/seed-cli.mjs "$@")
