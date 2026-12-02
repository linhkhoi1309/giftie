#!/bin/bash
# Signs in as each judge account (SPEC §1.2) and checks it gets its role from the live API:
# the user has a wallet, the shop partner gets its shop, the admin is an admin. Usage (CloudShell, repo root):
#   bash infra/check-judge-accounts.sh
set -uo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

POOL=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='$USER_POOL_NAME'].Id | [0]" --output text)
CLIENT=$(aws cognito-idp list-user-pool-clients --user-pool-id "$POOL" --max-results 60 \
  --query "UserPoolClients[?ClientName=='$USER_POOL_CLIENT_NAME'].ClientId | [0]" --output text)
API=$(aws lambda get-function-url-config --function-name "$(fn_name api)" --query FunctionUrl --output text)
API=${API%/}
PASSWORD=$(node -p "require('./src/shared/demo-accounts.json').password")

fails=0
check() { # check <username> <route> <node expression on the JSON body b> <label>
  local token body ok
  token=$(aws cognito-idp initiate-auth --client-id "$CLIENT" --auth-flow USER_PASSWORD_AUTH \
    --auth-parameters "USERNAME=$1,PASSWORD=$PASSWORD" --query AuthenticationResult.AccessToken --output text 2>/dev/null)
  if [ -z "$token" ] || [ "$token" = "None" ]; then echo "✗ $1 can't sign in"; fails=$((fails + 1)); return; fi
  body=$(curl -s -H "authorization: Bearer $token" "$API$2")
  ok=$(node -e "const b = JSON.parse(process.argv[1]); console.log(($3) ? 'yes' : 'no')" "$body" 2>/dev/null)
  if [ "$ok" = "yes" ]; then echo "✓ $1: $4"; else echo "✗ $1: $4 → ${body:0:200}"; fails=$((fails + 1)); fi
}

check user@giftie.demo /me 'b.name === "Khôi" && b.walletBalance >= 0 && !b.isAdmin && !b.partner' 'user with Khôi’s story, not admin, no shop'
check user@giftie.demo /recipients 'Array.isArray(b) && b.length >= 5' 'has Khôi’s people'
check shop@giftie.demo /me 'b.partner && b.partner.id === "hoa-moc-lan" && b.partner.role === "owner"' 'owner of Hoa Mộc Lan'
check shop@giftie.demo /partner/me 'b.partner && b.partner.status === "active" && b.role === "owner"' 'opens the partner portal'
check admin@giftie.demo /me 'b.isAdmin === true' 'is an admin'
check admin@giftie.demo /admin/partners 'Array.isArray(b) && b.length > 0' 'opens the admin dashboard'
check user@giftie.demo /admin/partners 'b.error === "forbidden"' 'a user is refused the admin API'

[ $fails -eq 0 ] && echo "All judge accounts work" || { echo "$fails problem(s)"; exit 1; }
