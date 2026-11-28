#!/bin/bash
# Calls the live api Lambda as a demo user and checks the B1.2 routes. Usage (CloudShell, repo root):
#   bash infra/smoke-api.sh            # as khoi
#   bash infra/smoke-api.sh lan
# Writes only to that user's partition, and puts back what it changes (profile fields, a throwaway recipient + occasion).
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

USERNAME=${1:-khoi}
POOL_ID=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='$USER_POOL_NAME'].Id | [0]" --output text)
CLIENT_ID=$(aws cognito-idp list-user-pool-clients --user-pool-id "$POOL_ID" --max-results 60 \
  --query "UserPoolClients[?ClientName=='$USER_POOL_CLIENT_NAME'].ClientId | [0]" --output text)
API=$(aws lambda get-function-url-config --function-name "$(fn_name api)" --query FunctionUrl --output text)
API=${API%/}
PASSWORD=$(node -p "require('./src/shared/demo-accounts.json').password")
PIN=$(node -p "require('./src/shared/demo-accounts.json').pin")
TOKEN=$(aws cognito-idp initiate-auth --client-id "$CLIENT_ID" --auth-flow USER_PASSWORD_AUTH \
  --auth-parameters "USERNAME=$USERNAME,PASSWORD=$PASSWORD" --query AuthenticationResult.AccessToken --output text)

fails=0
# check <expected status> <method> <path> [json body]  → prints the status and a short body; the body is in $BODY
check() {
  local want=$1 method=$2 path=$3 data=${4:-}
  local args=(-s -o /tmp/smoke.body -w '%{http_code}' -X "$method" -H "authorization: Bearer $TOKEN")
  [ -n "$data" ] && args+=(-H 'content-type: application/json' -d "$data")
  local got
  got=$(curl "${args[@]}" "$API$path")
  BODY=$(cat /tmp/smoke.body)
  if [ "$got" = "$want" ]; then echo "✓ $got $method $path  ${BODY:0:110}"; else echo "✗ $got (want $want) $method $path  ${BODY:0:300}"; fails=$((fails+1)); fi
}
field() { node -e "const b=JSON.parse(process.argv[1]); console.log(eval('b'+process.argv[2]))" "$BODY" "$1"; }

echo "▸ $API as $USERNAME"
check 200 GET /me
CAP=$(field .txnCap); ONBOARDED=$(field .onboarded); LANG_=$(field .language)
check 200 PATCH /me '{"language":"en","onboarded":true}'
check 403 PATCH /me '{"txnCap":40000000}'                       # raising a cap without the PIN
check 200 PATCH /me "{\"txnCap\":$((CAP + 1)),\"pin\":\"$PIN\"}"
check 200 PATCH /me "{\"txnCap\":$CAP,\"language\":\"$LANG_\",\"onboarded\":$ONBOARDED}"   # lowering: no PIN needed
check 400 PATCH /me '{"txnCap":"lots"}'
check 200 GET /ledger
check 200 GET /vouchers
check 200 GET /recipients
check 200 POST /recipients '{"name":"Smoke Test","relationship":"friend","kinshipTerm":"bạn","interests":["test"],"memories":["created by smoke-api.sh"]}'
RID=$(field .id); MID=$(field '.memories[0].id')
check 200 GET "/recipients/$RID"
check 200 PATCH "/recipients/$RID" '{"notes":"patched"}'
check 200 DELETE "/recipients/$RID/memories/$MID"
check 404 DELETE "/recipients/$RID/memories/$MID"
check 200 POST /occasions "{\"recipientId\":\"$RID\",\"type\":\"birthday\",\"title\":\"Smoke\",\"date\":\"2026-12-24\",\"recurring\":false}"
OID=$(field .id)
check 200 GET /occasions
check 204 DELETE "/occasions/$OID"
check 404 DELETE "/occasions/$OID"
check 400 POST /occasions '{"type":"party","title":"x","date":"2026-12-24"}'
check 200 GET /orders
check 404 GET /orders/does-not-exist
check 200 POST /cards/compose '{"mode":"ai","style":"wishes","length":"short","language":"vi","occasionType":"birthday"}'   # card writer (Nova)
check 400 POST /cards/compose '{"mode":"polish","style":"wishes","length":"short","language":"vi"}'
check 404 PATCH /cards/does-not-exist '{"message":"hi"}'
check 200 GET /notifications
check 404 POST /notifications/does-not-exist/read
check 200 GET /conversations
check 200 GET /funds
check 404 GET /funds/does-not-exist
check 404 GET /no/such/route
check 404 GET /public/cards/no-such-slug
check 200 GET /public/cards/demo                                # seeded by infra/seed.sh
TOKEN=bad check 401 GET /me
TOKEN= check 401 GET /me

# No DELETE /recipients route yet: remove the throwaway recipient directly
aws dynamodb delete-item --table-name "$TABLE_NAME" --key "{\"pk\":{\"S\":\"USER#$USERNAME\"},\"sk\":{\"S\":\"RECIPIENT#$RID\"}}"
echo "▸ cleaned up recipient $RID"

echo
if [ "$fails" = 0 ]; then echo "All checks passed."; else echo "$fails check(s) failed."; exit 1; fi
