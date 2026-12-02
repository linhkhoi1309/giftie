#!/bin/bash
# Creates the demo accounts with the shared password from src/shared/demo-accounts.json: the users (khoi, lan, hung,
# user@giftie.demo), the shop partner (shop@giftie.demo) and the admin (admin@giftie.demo, in the Cognito group "admin").
# Idempotent: existing users get their name and password reset. Run after infra/setup.sh:
#   source infra/node22.sh && bash infra/demo-users.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

USER_POOL_ID=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='$USER_POOL_NAME'].Id | [0]" --output text)
[ "$USER_POOL_ID" != "None" ] || { echo "User pool $USER_POOL_NAME not found: run infra/setup.sh first" >&2; exit 1; }

PASSWORD=$(node -p "require('./src/shared/demo-accounts.json').password")
node -e "const d = require('./src/shared/demo-accounts.json'); for (const a of [...d.accounts, ...(d.partners ?? []), ...(d.admins ?? [])]) console.log(a.username + '\t' + a.name)" |
while IFS=$'\t' read -r username name; do
  # An email-style login (the judge accounts, …@giftie.demo) also gets it as a verified email, like a signed-up user;
  # nothing is ever sent to it (no welcome message, and the .demo domain doesn't exist)
  attrs=(Name=name,Value="$name")
  [[ $username == *@* ]] && attrs+=(Name=email,Value="$username" Name=email_verified,Value=true)
  if aws cognito-idp admin-get-user --user-pool-id "$USER_POOL_ID" --username "$username" >/dev/null 2>&1; then
    echo "▸ user $username exists"
    aws cognito-idp admin-update-user-attributes --user-pool-id "$USER_POOL_ID" --username "$username" \
      --user-attributes "${attrs[@]}"
  else
    echo "▸ creating user $username ($name)"
    aws cognito-idp admin-create-user --user-pool-id "$USER_POOL_ID" --username "$username" \
      --user-attributes "${attrs[@]}" --message-action SUPPRESS >/dev/null
  fi
  # Permanent password: no "change password on first login" step for judges
  aws cognito-idp admin-set-user-password --user-pool-id "$USER_POOL_ID" --username "$username" \
    --password "$PASSWORD" --permanent
done

# Admins: the /admin dashboard reads the group from the access token (SPEC §5.22)
aws cognito-idp get-group --user-pool-id "$USER_POOL_ID" --group-name admin >/dev/null 2>&1 ||
  aws cognito-idp create-group --user-pool-id "$USER_POOL_ID" --group-name admin --description "Giftie admin dashboard" >/dev/null
for admin in $(node -p "(require('./src/shared/demo-accounts.json').admins ?? []).map((a) => a.username).join(' ')"); do
  aws cognito-idp admin-add-user-to-group --user-pool-id "$USER_POOL_ID" --username "$admin" --group-name admin
  echo "▸ $admin is an admin"
done

aws cognito-idp list-users --user-pool-id "$USER_POOL_ID" --query 'Users[].[Username,UserStatus]' --output table
