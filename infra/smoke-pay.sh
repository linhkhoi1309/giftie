#!/bin/bash
# Checks payment (B2.5) and order statuses (B2.6) on the live api Lambda. Usage (CloudShell, repo root):
#   bash infra/smoke-pay.sh          # as khoi
#   bash infra/smoke-pay.sh hung     # Hùng is near his monthly cap: the tea order is refused instead
# Until request_approval (B2.4) exists, it writes pending orders straight into the user's partition, pays them,
# then re-seeds that user (infra/seed.sh) so the wallet, ledger and inbox are back to the demo state.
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
expect() { if [ "$1" = "$2" ]; then echo "  ✓ $3: $1"; else echo "  ✗ $3: got $1, want $2"; fails=$((fails+1)); fi; }

check 200 GET /me
TODAY=$(field .today); BALANCE=$(field .walletBalance); SPENT=$(field .monthSpent)
TOMORROW=$(node -p "new Date(Date.parse('${TODAY}T00:00:00Z') + 864e5).toISOString().slice(0, 10)")
YESTERDAY=$(node -p "new Date(Date.parse('${TODAY}T00:00:00Z') - 864e5).toISOString().slice(0, 10)")

# put_order <id> <status> <product id> <price> <qty> <total> [slot date]  → a gift order with no vouchers
put_order() {
  local item
  item=$(node -e '
    const [user, id, status, productId, price, qty, total, slotDate] = process.argv.slice(1)
    const m = (v) => typeof v === "string" ? { S: v } : typeof v === "number" ? { N: String(v) }
      : Array.isArray(v) ? { L: v.map(m) } : { M: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, m(x)])) }
    const now = new Date().toISOString(), p = Number(price), q = Number(qty)
    const slot = slotDate ? { slotId: `slot-${slotDate}-0900`, date: slotDate, from: "09:00", to: "11:00", fee: 0 } : undefined
    const history = [{ status: "pending_approval", at: now }]
    if (status === "scheduled") history.push({ status: "paid", at: now }, { status: "scheduled", at: now })
    const order = { id, type: "gift", recipientId: "r-smoke", items: [{ productId, name: productId, price: p, quantity: q }],
      voucherIds: [], subtotal: p * q, discount: 0, shipping: slot ? 20000 : 0, total: Number(total), status,
      statusHistory: history, ...(slot ? { deliverySlot: slot } : {}), createdAt: now }
    const item = { pk: `USER#${user}`, sk: `ORDER#${id}`, model: "ORDER", owner: user, ...order }
    console.log(JSON.stringify(Object.fromEntries(Object.entries(item).map(([k, v]) => [k, m(v)]))))
  ' "$USERNAME" "$@")
  aws dynamodb put-item --table-name "$TABLE_NAME" --item "$item"
}

# put_delivery_job <order id> <runAt>  → the worker's pending job for a booked parcel
put_delivery_job() {
  local item
  item=$(node -e '
    const [user, orderId, runAt] = process.argv.slice(1), id = `j-deliv-${orderId}`
    const S = (s) => ({ S: s })
    console.log(JSON.stringify({ pk: S(`USER#${user}`), sk: S(`JOB#${id}`), gsi1pk: S("JOB#pending"), gsi1sk: S(runAt),
      model: S("JOB"), owner: S(user), id: S(id), kind: S("delivery_step"), runAt: S(runAt),
      payload: { M: { orderId: S(orderId) } }, status: S("pending"), attempts: { N: "0" }, createdAt: S(new Date().toISOString()) }))
  ' "$USERNAME" "$@")
  aws dynamodb put-item --table-name "$TABLE_NAME" --item "$item"
}
# raw <sk> <attribute>  → read straight from DynamoDB, bypassing the API (whose reads advance orders themselves)
raw() {
  aws dynamodb get-item --table-name "$TABLE_NAME" --key "{\"pk\":{\"S\":\"USER#$USERNAME\"},\"sk\":{\"S\":\"$1\"}}" \
    --query "Item.$2.S" --output text
}

echo "▸ $API as $USERNAME (balance $BALANCE, spent this month $SPENT, today $TODAY)"
put_order ord-smoke-tea pending_approval p-tea-set 420000 1 440000 "$TOMORROW"
put_order ord-smoke-race pending_approval p-egift-books 300000 1 300000
put_order ord-smoke-egift pending_approval p-egift-coffee 350000 1 350000
put_order ord-smoke-tampered pending_approval p-tea-set 420000 1 1000 "$TOMORROW"
put_order ord-smoke-big pending_approval p-tea-premium 1100000 2 2220000 "$TOMORROW"
put_order ord-smoke-today pending_approval p-tea-set 420000 1 440000 "$TODAY"
put_order ord-smoke-past scheduled p-tea-set 420000 1 440000 "$YESTERDAY"
put_order ord-smoke-due scheduled p-tea-set 420000 1 440000 "$YESTERDAY"
put_delivery_job ord-smoke-due "$(node -p "new Date(Date.parse('${YESTERDAY}T09:00:00+07:00') - 50 * 60e3).toISOString()")"

echo "1) payment"
check 403 POST /orders/ord-smoke-tea/approve '{"pin":"000000"}'
if [ "$USERNAME" = hung ]; then
  check 409 POST /orders/ord-smoke-tea/approve "{\"pin\":\"$PIN\"}"; expect "$(field .error)" over_monthly_cap "near the monthly cap"
else
  check 200 POST /orders/ord-smoke-tea/approve "{\"pin\":\"$PIN\"}"; expect "$(field .status)" scheduled "parcel booked"
  expect "$(raw JOB#j-deliv-ord-smoke-tea gsi1pk)" JOB#pending "delivery job queued for the worker"
  check 409 POST /orders/ord-smoke-tea/approve "{\"pin\":\"$PIN\"}"; expect "$(field .error)" not_pending "second tap"
  check 200 POST /orders/ord-smoke-egift/approve "{\"pin\":\"$PIN\"}"; expect "$(field .status)" delivered "e-gift sent"
  echo "  double tap: two approvals at once"
  for i in 1 2; do
    curl -s -o "/tmp/race.$i" -w '%{http_code}\n' -X POST -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
      -d "{\"pin\":\"$PIN\"}" "$API/orders/ord-smoke-race/approve" > "/tmp/race.$i.code" &
  done
  wait
  expect "$(cat /tmp/race.1.code /tmp/race.2.code | sort | tr '\n' ' ')" "200 409 " "one paid, one refused"
  check 200 GET /me
  expect "$(field .walletBalance)" $((BALANCE - 440000 - 350000 - 300000)) "balance charged once per order"
  expect "$(field .monthSpent)" $((SPENT + 440000 + 350000 + 300000)) "monthly spend"
  check 200 GET /ledger
  expect "$(field ".filter((e) => e.orderId?.startsWith('ord-smoke')).length")" 3 "ledger entries"
  check 200 GET /notifications
  expect "$(field ".some((n) => n.id === 'n-ord-smoke-tea')")" true "delivery booked in the inbox"
fi
check 409 POST /orders/ord-smoke-tampered/approve "{\"pin\":\"$PIN\"}"; expect "$(field .error)" price_changed "tampered total"
check 409 POST /orders/ord-smoke-big/approve "{\"pin\":\"$PIN\"}"; expect "$(field .error)" over_txn_cap "over the per-payment cap"
[ "$USERNAME" = hung ] || { check 409 POST /orders/ord-smoke-today/approve "{\"pin\":\"$PIN\"}"; expect "$(field .error)" slot_unavailable "same-day slot"; }

echo "2) order statuses"
check 200 GET /orders/ord-smoke-past
expect "$(field .status)" delivered "yesterday's parcel"
expect "$(field ".statusHistory.map((h) => h.status).join(' → ')")" "pending_approval → paid → scheduled → out_for_delivery → delivered" "timeline"
check 200 POST /orders/ord-smoke-big/cancel
check 409 POST /orders/ord-smoke-big/cancel

echo "3) worker (B2.7)"
aws lambda invoke --function-name "$(fn_name worker)" --cli-binary-format raw-in-base64-out \
  --payload "{\"userId\":\"$USERNAME\"}" /tmp/worker.out >/dev/null
echo "  worker run: $(cat /tmp/worker.out)"
expect "$(raw ORDER#ord-smoke-due status)" delivered "due parcel delivered without any read"
expect "$(raw JOB#j-deliv-ord-smoke-due status)" done "its job is done"
expect "$(raw JOB#j-deliv-ord-smoke-due gsi1pk)" None "and off the pending list"
[ "$USERNAME" = hung ] || expect "$(raw JOB#j-deliv-ord-smoke-tea status)" pending "tomorrow's parcel still waits"

echo "4) PIN attempt limit"
for i in 1 2 3 4; do check 403 POST /orders/ord-smoke-today/approve '{"pin":"000000"}'; done
check 429 POST /orders/ord-smoke-today/approve '{"pin":"000000"}'; expect "$(field .error)" pin_locked "fifth wrong PIN locks"
check 429 POST /orders/ord-smoke-today/approve "{\"pin\":\"$PIN\"}"; expect "$(field .error)" pin_locked "right PIN while locked"
check 429 PATCH /me '{"txnCap":9000000,"pin":"000000"}'

echo "5) back to the demo state"
bash infra/seed.sh "$USERNAME" >/dev/null && echo "  ✓ re-seeded $USERNAME"

echo
if [ "$fails" = 0 ]; then echo "All checks passed."; else echo "$fails check(s) failed."; exit 1; fi
