#!/bin/bash
# Talks to the live agent Lambda as a demo user and prints the streamed events. Usage (CloudShell, repo root):
#   bash infra/smoke-agent.sh                         # as khoi, a two-turn chat + context + auth checks
#   bash infra/smoke-agent.sh lan "Quỹ của sếp sao rồi?" ["follow-up"]
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

USERNAME=${1:-khoi}
MESSAGE=${2:-Sinh nhật mẹ sắp tới, tặng gì tầm 500k nhỉ?}
FOLLOW_UP=${3:-Lấy bộ trà sen nhé, giá bao nhiêu?}
POOL_ID=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='$USER_POOL_NAME'].Id | [0]" --output text)
CLIENT_ID=$(aws cognito-idp list-user-pool-clients --user-pool-id "$POOL_ID" --max-results 60 \
  --query "UserPoolClients[?ClientName=='$USER_POOL_CLIENT_NAME'].ClientId | [0]" --output text)
AGENT=$(aws lambda get-function-url-config --function-name "$(fn_name agent)" --query FunctionUrl --output text)
PASSWORD=$(node -p "require('./src/shared/demo-accounts.json').password")
TOKEN=$(aws cognito-idp initiate-auth --client-id "$CLIENT_ID" --auth-flow USER_PASSWORD_AUTH \
  --auth-parameters "USERNAME=$USERNAME,PASSWORD=$PASSWORD" --query AuthenticationResult.AccessToken --output text)

# say <json body> → streams the turn, prints one short line per event, sets CONV to the conversation id
say() {
  local start=$(date +%s%N)
  curl -sN -X POST "$AGENT" -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d "$1" > /tmp/agent.ndjson
  node -e '
    const lines = require("fs").readFileSync("/tmp/agent.ndjson", "utf8").split("\n").filter(Boolean)
    for (const l of lines) {
      let e; try { e = JSON.parse(l) } catch { console.log("  ✗ not JSON:", l.slice(0, 200)); process.exitCode = 1; continue }
      if (e.type === "step") { if (e.status !== "running") console.log(`  ⚙ ${e.tool} ${e.status} ${e.ms}ms  in: ${e.input}  out: ${e.output}`) }
      else if (e.type === "message") console.log(`  💬 ${e.text}`)
      else if (e.type === "ui") {
        const b = e.block
        const detail = b.kind === "gift_options" ? b.options.map((o) => `${o.name} ${o.price}`).join(" | ")
          : b.kind === "card_preview" ? "\n" + (b.options ?? []).map((o) => `     ${o.verseChecked ? "✓" : "·"} ${o.message.replace(/\n/g, " / ")}`).join("\n")
          : b.kind === "price_breakdown" ? `${b.lines.map((l) => `${l.label} ${l.amount}`).join(" | ")} = ${b.total} (saved ${b.saved})` : ""
        console.log(`  🧩 ${b.kind} ${detail}`)
      }
      else console.log(`  ■ ${JSON.stringify(e)}`)
    }
    const last = JSON.parse(lines.at(-1) ?? "{}")
    if (last.type !== "done") { console.log("  ✗ stream did not end with done"); process.exitCode = 1 }
    else require("fs").writeFileSync("/tmp/agent.conv", last.conversationId)'
  echo "  ⏱ $(( ($(date +%s%N) - start) / 1000000 )) ms"
  CONV=$(cat /tmp/agent.conv 2>/dev/null || true)
}

echo "▸ $AGENT as $USERNAME"
rm -f /tmp/agent.conv
echo "1) $MESSAGE"
say "$(node -e 'console.log(JSON.stringify({ message: process.argv[1] }))' "$MESSAGE")"
echo "2) follow-up in the same conversation ($CONV)"
say "$(node -e 'console.log(JSON.stringify({ conversationId: process.argv[1], message: process.argv[2] }))' "$CONV" "$FOLLOW_UP")"
if [ "$USERNAME" = khoi ]; then
  echo "3) new chat opened from the birthday reminder (context)"
  say '{"message":"Giúp mình lên kế hoạch quà nhé","context":{"recipientId":"r-me","occasionId":"o-bday-r-me"}}'
fi

echo "4) auth and input checks"
code() { curl -s -o /dev/null -w '%{http_code}' -X POST "$AGENT" -H 'content-type: application/json' "$@"; }
echo "  no token → $(code -d '{"message":"hi"}')  (want 401)"
echo "  no message → $(code -H "authorization: Bearer $TOKEN" -d '{}')  (want 400)"
