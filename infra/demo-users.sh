#!/bin/bash
# Creates the 3 demo users (PLAN.md B1.1) with the shared password from src/shared/demo-accounts.json.
# Idempotent: existing users get their name and password reset. Run after infra/setup.sh:
#   source infra/node22.sh && bash infra/demo-users.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

USER_POOL_ID=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='$USER_POOL_NAME'].Id | [0]" --output text)
[ "$USER_POOL_ID" != "None" ] || { echo "User pool $USER_POOL_NAME not found: run infra/setup.sh first" >&2; exit 1; }

PASSWORD=$(node -p "require('./src/shared/demo-accounts.json').password")
node -e "const d = require('./src/shared/demo-accounts.json'); for (const a of [...d.accounts, ...(d.partners ?? [])]) console.log(a.username + '\t' + a.name)" |
while IFS=$'\t' read -r username name; do
  if aws cognito-idp admin-get-user --user-pool-id "$USER_POOL_ID" --username "$username" >/dev/null 2>&1; then
    echo "▸ user $username exists"
    aws cognito-idp admin-update-user-attributes --user-pool-id "$USER_POOL_ID" --username "$username" \
      --user-attributes Name=name,Value="$name"
  else
    echo "▸ creating user $username ($name)"
    aws cognito-idp admin-create-user --user-pool-id "$USER_POOL_ID" --username "$username" \
      --user-attributes Name=name,Value="$name" --message-action SUPPRESS >/dev/null
  fi
  # Permanent password: no "change password on first login" step for judges
  aws cognito-idp admin-set-user-password --user-pool-id "$USER_POOL_ID" --username "$username" \
    --password "$PASSWORD" --permanent
done

aws cognito-idp list-users --user-pool-id "$USER_POOL_ID" --query 'Users[].[Username,UserStatus]' --output table
