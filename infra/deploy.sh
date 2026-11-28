#!/bin/bash
# Bundles the Lambdas and uploads their code. Usage (CloudShell, repo root):
#   bash infra/deploy.sh          # all functions
#   bash infra/deploy.sh api      # one function
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

(cd backend && npm install --no-audit --no-fund --silent && node build.mjs ${1:-})
for zip in backend/dist/*.zip; do
  name=$(basename "$zip" .zip)
  [ -n "${1:-}" ] && [ "$name" != "$1" ] && continue
  fn=$(fn_name "$name")
  if ! aws lambda get-function --function-name "$fn" >/dev/null 2>&1; then
    echo "▸ skipping $fn: it doesn't exist yet (bash infra/setup.sh creates it)"
    continue
  fi
  echo "▸ deploying $fn"
  aws lambda update-function-code --function-name "$fn" --zip-file "fileb://$zip" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$fn"
done
echo "Done."
