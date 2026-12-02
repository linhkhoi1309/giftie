#!/bin/bash
# Run once, last, right before judging (docs/TESTING.md): tidies what judges see, checks it, and snapshots it.
#   1. a safety snapshot "before-cleanup" (undo: bash infra/backup.sh restore <name> && bash infra/backup.sh use <table>)
#   2. removes leftover logins (admin, hoamoclan: replaced by the judge accounts) from Cognito and their data
#   3. makes each demo shop's owner its judge login and clears the audit log (test runs filled it)
#   4. resets the demo accounts and the catalog (infra/seed.sh)
#   5. checks the money and the judge accounts, then snapshots "before-judging"
# After this, don't run infra/test-api.sh or deploy again until judging is over. Usage (CloudShell, repo root):
#   bash infra/prepare-judging.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account
source infra/node22.sh >/dev/null 2>&1 || true

OLD_LOGINS=(admin hoamoclan)
POOL=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='$USER_POOL_NAME'].Id | [0]" --output text)

echo "▸ 1/5 safety snapshot"
bash infra/backup.sh snapshot before-cleanup

echo "▸ 2/5 leftover logins"
for u in "${OLD_LOGINS[@]}"; do
  if aws cognito-idp admin-get-user --user-pool-id "$POOL" --username "$u" >/dev/null 2>&1; then
    aws cognito-idp admin-delete-user --user-pool-id "$POOL" --username "$u"
    echo "  $u: Cognito login deleted"
  else
    echo "  $u: no Cognito login"
  fi
done

echo "▸ 3/5 shop owners and audit log"
(cd backend && npm install --no-audit --no-fund --silent && node build.mjs prepare && TABLE_NAME=$TABLE_NAME node dist/prepare-cli.mjs "${OLD_LOGINS[@]}")

echo "▸ 4/5 demo accounts and catalog"
bash infra/seed.sh

echo "▸ 5/5 checks"
bash infra/check-money.sh
bash infra/check-judge-accounts.sh
bash infra/backup.sh snapshot before-judging
echo "Ready for judging. Freeze: no deploys, no test-api.sh."
