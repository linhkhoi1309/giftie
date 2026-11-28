#!/bin/bash
# Checks group gifting (B3.2–B3.6), the budget insight (B4.4), the time machine and reset (B4.3) and reminders
# (B4.1/B4.2) on the live api Lambda, as Lan. Usage (CloudShell, repo root, after bash infra/deploy.sh api):
#   bash infra/smoke-funds.sh
# It changes Lan's demo data (pays her funds, refunds one, moves her clock), then resets her at the end.
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

USERNAME=lan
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
check() {
  local want=$1 method=$2 path=$3 data=${4:-} auth=${5:-yes}
  local args=(-s -o /tmp/smoke.body -w '%{http_code}' -X "$method")
  [ "$auth" = yes ] && args+=(-H "authorization: Bearer $TOKEN")
  [ -n "$data" ] && args+=(-H 'content-type: application/json' -d "$data")
  local got
  got=$(curl "${args[@]}" "$API$path")
  BODY=$(cat /tmp/smoke.body)
  if [ "$got" = "$want" ]; then echo "✓ $got $method $path  ${BODY:0:110}"; else echo "✗ $got (want $want) $method $path  ${BODY:0:300}"; fails=$((fails+1)); fi
}
field() { node -e "const b=JSON.parse(process.argv[1]); console.log(eval('b'+process.argv[2]))" "$BODY" "$1"; }
expect() { if [ "$1" = "$2" ]; then echo "  ✓ $3: $1"; else echo "  ✗ $3: got $1, want $2"; fails=$((fails+1)); fi; }

echo "== reset Lan"
check 200 POST /demo/reset
check 200 GET /me
BALANCE=$(field .walletBalance)

echo "== public chip-in page (no login)"
check 200 GET /public/funds/sinh-nhat-anh-minh '' no
expect "$(field .fund.status)" collecting "fund A is collecting"
check 404 GET /public/funds/khong-co '' no
check 400 POST /public/funds/sinh-nhat-anh-minh/contribute '{"name":"","amount":5}' no

echo "== Fund A: a judge chips in, then teammates (auto-buy at 100%, surplus back)"
check 200 POST /public/funds/sinh-nhat-anh-minh/contribute '{"name":"Giám khảo","amount":200000,"wish":"Chúc anh sinh nhật vui!"}' no
check 200 POST /funds/fund-minh/remind
check 200 POST /funds/fund-minh/simulate
expect "$(field .fund.status)" ordered "fund A ordered the plan"
ORDER=$(field .fund.orderId)
expect "$(field ".feed.some(f => f.kind === 'refunded')")" true "surplus refunded in the feed"
check 200 GET "/orders/$ORDER"
expect "$(field .type)" group "auto-buy order type"
expect "$(field .status)" scheduled "auto-buy order booked"
expect "$(field ".card.message.includes('Giám khảo')")" true "combined card has the judge's wish"
check 200 GET /me
REFUNDED=$(field .walletBalance)
expect "$([ "$REFUNDED" -gt "$BALANCE" ] && echo more || echo same)" more "Lan's share of the surplus is back in her wallet"
check 409 POST /public/funds/sinh-nhat-anh-minh/contribute '{"name":"Muộn","amount":100000}' no

echo "== Fund B: expire now, then refund everyone"
check 200 POST /funds/fund-thao/expire
expect "$(field .fund.status)" deadline_missed "fund B missed its deadline"
check 409 POST /funds/fund-thao/simulate
check 200 POST /funds/fund-thao/deadline-action '{"action":"refund"}'
expect "$(field .fund.status)" refunded "fund B refunded"
expect "$(field ".contributions.filter(c => c.status === 'refunded').length")" 2 "both payers refunded"
check 409 POST /funds/fund-thao/deadline-action '{"action":"refund"}'
check 200 GET /ledger
expect "$(field "[0].kind")" refund "latest ledger entry is the refund"

echo "== pre-approval needs the PIN"
check 403 POST /funds/fund-minh/approve '{"pin":"000000","approvedMaxPrice":1900000}'

echo "== budget insight, occasions + reminder job"
check 200 GET /insights/budget
expect "$(field .windowDays)" 30 "30-day window"
check 200 POST /occasions '{"type":"birthday","title":"Sinh nhật Smoke","date":"2000-12-24","recurring":true,"reminderDaysBefore":7}'
OCC=$(field .id)
JOB=$(aws dynamodb get-item --table-name "$TABLE_NAME" --key "{\"pk\":{\"S\":\"USER#lan\"},\"sk\":{\"S\":\"JOB#j-rem-$OCC\"}}" --query Item.kind.S --output text)
expect "$JOB" reminder "reminder job armed"
check 200 DELETE "/occasions/$OCC"

echo "== time machine: jump fires the reminder, reset goes back"
check 200 POST /demo/time '{"action":"jump_next_occasion"}'
OFFSET=$(field .timeOffsetDays)
expect "$([ "$OFFSET" -gt 0 ] && echo moved || echo still)" moved "clock moved ahead ($OFFSET days)"
check 200 GET /notifications
expect "$(field "[0].type")" reminder "newest inbox item is the reminder"
check 200 POST /demo/time '{"action":"plus_day"}'
expect "$(field .timeOffsetDays)" "$((OFFSET + 1))" "+1 day"
check 200 POST /demo/time '{"action":"reset"}'
expect "$(field .timeOffsetDays)" 0 "back to today"

echo "== reset Lan again"
check 200 POST /demo/reset
check 200 GET /funds/fund-minh
expect "$(field .fund.status)" collecting "fund A is back at 60%"

if [ "$fails" -eq 0 ]; then echo "All fund checks passed"; else echo "$fails check(s) failed"; exit 1; fi
