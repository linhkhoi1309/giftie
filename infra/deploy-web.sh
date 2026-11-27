#!/bin/bash
# Builds the PWA and publishes it to Amplify Hosting (manual deploy, no Git connection needed).
# Usage (CloudShell, repo root, after infra/setup.sh):  bash infra/deploy-web.sh
# To publish a build made elsewhere:                    bash infra/deploy-web.sh --skip-build
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

[ -f .env.production.local ] || { echo "Run infra/setup.sh first (it writes .env.production.local)." >&2; exit 1; }
if [ "${1:-}" != "--skip-build" ]; then
  npm ci --no-audit --no-fund
  npm run build
fi

APP_ID=$(aws amplify list-apps --query "apps[?name=='$AMPLIFY_APP_NAME'].appId | [0]" --output text)
rm -f /tmp/giftie-web.zip && (cd dist && zip -q -r /tmp/giftie-web.zip .)

read -r JOB_ID UPLOAD_URL < <(aws amplify create-deployment --app-id "$APP_ID" --branch-name "$AMPLIFY_BRANCH" \
  --query '[jobId,zipUploadUrl]' --output text)
curl -fsS -X PUT -H 'Content-Type: application/zip' --upload-file /tmp/giftie-web.zip "$UPLOAD_URL"
aws amplify start-deployment --app-id "$APP_ID" --branch-name "$AMPLIFY_BRANCH" --job-id "$JOB_ID" >/dev/null

echo "▸ deployment job $JOB_ID started"
while :; do
  STATUS=$(aws amplify get-job --app-id "$APP_ID" --branch-name "$AMPLIFY_BRANCH" --job-id "$JOB_ID" --query job.summary.status --output text)
  case $STATUS in SUCCEED) break;; FAILED|CANCELLED) echo "Deployment $STATUS" >&2; exit 1;; esac
  sleep 3
done
echo "Live: https://$AMPLIFY_BRANCH.$APP_ID.amplifyapp.com"
