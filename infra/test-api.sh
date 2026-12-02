#!/bin/bash
# Live API tests (docs/TESTING.md, docs/SPEC.md §9) against the deployed api, as the demo accounts:
#   khoi buys, lan is admin for the run, hung owns a throwaway test shop.
# Afterwards: the money check on what the tests did, then clean-up (admin group, memberships, the test shop and its
# products and offers, a reseed of the demo accounts) and the money check again. Usage (CloudShell, repo root):
#   bash infra/test-api.sh
set -uo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account
source infra/node22.sh >/dev/null 2>&1 || true

POOL=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='$USER_POOL_NAME'].Id | [0]" --output text)
CLIENT=$(aws cognito-idp list-user-pool-clients --user-pool-id "$POOL" --max-results 60 \
  --query "UserPoolClients[?ClientName=='$USER_POOL_CLIENT_NAME'].ClientId | [0]" --output text)
API=$(aws lambda get-function-url-config --function-name "$(fn_name api)" --query FunctionUrl --output text)
PASSWORD=$(node -p "require('./src/shared/demo-accounts.json').password")
PIN=$(node -p "require('./src/shared/demo-accounts.json').pin")

# lan is admin for this run only (the group is read from the token, so add before signing in)
aws cognito-idp admin-add-user-to-group --user-pool-id "$POOL" --username lan --group-name admin
token() {
  aws cognito-idp initiate-auth --client-id "$CLIENT" --auth-flow USER_PASSWORD_AUTH \
    --auth-parameters "USERNAME=$1,PASSWORD=$PASSWORD" --query AuthenticationResult.AccessToken --output text
}

cleanup() {
  echo; echo "▸ clean-up"
  aws cognito-idp admin-remove-user-from-group --user-pool-id "$POOL" --username lan --group-name admin || true
  if [ -f /tmp/test-api-created.json ]; then
    node -e '
      const c = require("/tmp/test-api-created.json")
      const keys = []
      if (c.shopId) keys.push(["PARTNERS", "PARTNER#" + c.shopId])
      for (const m of c.members) keys.push(["PARTNERS", "MEMBER#" + m])
      for (const p of c.products.filter(Boolean)) keys.push(["CATALOG", "PRODUCT#" + p])
      for (const o of c.offers.filter(Boolean)) keys.push(["CATALOG", "OFFER#" + o])
      console.log(keys.map(([pk, sk]) => pk + " " + sk).join("\n"))
    ' | while read -r pk sk; do
      aws dynamodb delete-item --table-name "$TABLE_NAME" --key "{\"pk\":{\"S\":\"$pk\"},\"sk\":{\"S\":\"$sk\"}}" && echo "  deleted $sk"
    done
  fi
  # Any test shop left by an earlier run that stopped halfway: its shop record, products and offers (ids start qa-shop-)
  for sk in $(aws dynamodb query --table-name "$TABLE_NAME" --key-condition-expression 'pk = :p AND begins_with(sk, :s)' \
      --expression-attribute-values '{":p":{"S":"PARTNERS"},":s":{"S":"PARTNER#qa-shop-"}}' --query 'Items[].sk.S' --output text); do
    aws dynamodb delete-item --table-name "$TABLE_NAME" --key "{\"pk\":{\"S\":\"PARTNERS\"},\"sk\":{\"S\":\"$sk\"}}" && echo "  deleted $sk"
  done
  for sk in $(aws dynamodb query --table-name "$TABLE_NAME" --key-condition-expression 'pk = :p' \
      --filter-expression 'begins_with(partnerId, :q)' \
      --expression-attribute-values '{":p":{"S":"CATALOG"},":q":{"S":"qa-shop-"}}' --query 'Items[].sk.S' --output text); do
    aws dynamodb delete-item --table-name "$TABLE_NAME" --key "{\"pk\":{\"S\":\"CATALOG\"},\"sk\":{\"S\":\"$sk\"}}" && echo "  deleted $sk"
  done
  # members by user id too, in case the run stopped before writing the list
  for m in hung khoi; do
    aws dynamodb delete-item --table-name "$TABLE_NAME" --key "{\"pk\":{\"S\":\"PARTNERS\"},\"sk\":{\"S\":\"MEMBER#$m\"}}" >/dev/null 2>&1 || true
  done
  bash infra/seed.sh >/tmp/test-api-seed.log 2>&1 && echo "  demo accounts reseeded"
  echo "▸ money check after clean-up"
  bash infra/check-money.sh 2>&1 | grep -E '✓|✗|Money|problem'
}
trap cleanup EXIT

rm -f /tmp/test-api-created.json
bash infra/seed.sh >/tmp/test-api-seed.log 2>&1 && echo "▸ demo accounts reseeded before the run"
export API PIN
export DEMO_PIN=$PIN
export TOKEN_KHOI=$(token khoi) TOKEN_LAN=$(token lan) TOKEN_HUNG=$(token hung)

node infra/test-api.mjs
STATUS=$?

echo; echo "▸ money check on what the tests did (before clean-up)"
bash infra/check-money.sh 2>&1 | grep -E '✓|✗|Money|problem'
exit $STATUS
