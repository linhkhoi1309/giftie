#!/bin/bash
# Places and pays one order to Hoa Mộc Lan (the manual demo shop) as a demo user, so the shop portal has an order
# waiting to be accepted: for a demo, or to see the new-order alert. Usage (CloudShell, repo root):
#   bash infra/demo-order.sh            # as khoi
#   bash infra/demo-order.sh lan
# The order is real demo money: accept it in the portal within 30 minutes, or it refunds itself.
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

USERNAME=${1:-khoi}
POOL=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='$USER_POOL_NAME'].Id | [0]" --output text)
CLIENT=$(aws cognito-idp list-user-pool-clients --user-pool-id "$POOL" --max-results 60 \
  --query "UserPoolClients[?ClientName=='$USER_POOL_CLIENT_NAME'].ClientId | [0]" --output text)
API=$(aws lambda get-function-url-config --function-name "$(fn_name api)" --query FunctionUrl --output text)
export API=${API%/}
export PIN=$(node -p "require('./src/shared/demo-accounts.json').pin")
export TOKEN=$(aws cognito-idp initiate-auth --client-id "$CLIENT" --auth-flow USER_PASSWORD_AUTH \
  --auth-parameters "USERNAME=$USERNAME,PASSWORD=$(node -p "require('./src/shared/demo-accounts.json').password")" \
  --query AuthenticationResult.AccessToken --output text)

node --input-type=module -e '
const call = async (method, path, body) => {
  const r = await fetch(process.env.API + path, {
    method,
    headers: { authorization: `Bearer ${process.env.TOKEN}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(j)}`)
  return j
}
const shop = await call("GET", "/shop/hoa-moc-lan")
const product = shop.products.find((p) => p.stock !== 0) ?? shop.products[0]
const people = await call("GET", "/recipients")
const person = people.find((p) => p.deliveryArea === "HCM" || p.deliveryArea === "HN") ?? people[0]
const quote = await call("POST", "/shop/quote", { items: [{ productId: product.id }], recipientId: person.id })
const slot = quote.slots[0]
const { orderId } = await call("POST", "/shop/checkout", {
  items: [{ productId: product.id }],
  recipientId: person.id,
  slotId: slot.slotId,
  cardMessage: "Chúc mừng! (đơn demo)",
})
const paid = await call("POST", `/orders/${orderId}/approve`, { pin: process.env.PIN })
console.log(`▸ ${product.name} → ${person.name}, ${slot.date} ${slot.from}–${slot.to}, ${paid.total.toLocaleString("vi-VN")}₫`)
console.log(`▸ order ${orderId} is ${paid.status}; accept it in the portal before ${new Date(paid.acceptBy).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`)
'
