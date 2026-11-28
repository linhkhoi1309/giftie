#!/bin/bash
# Writes real lục bát cards with Nova for 8 recipients from the demo personas and prints them with the pipeline
# steps (B2.2). Nothing is deployed and no data is touched; uses this CloudShell user's Bedrock access.
# Usage (CloudShell, repo root):
#   bash infra/try-lucbat.sh       # all 8 cases (~1–2 min)
#   bash infra/try-lucbat.sh 1     # only case 1 (Khôi → Mẹ, birthday)
# Results are also saved to ~/lucbat-results.txt (CloudShell → Actions → Download file).
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

(cd backend && npm install --no-audit --no-fund --silent && node build.mjs lucbat && node dist/lucbat-cli.mjs "$@")
mv backend/lucbat-results.txt ~/lucbat-results.txt
echo "→ ~/lucbat-results.txt"
