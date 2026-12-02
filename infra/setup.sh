#!/bin/bash
# Creates the Giftie infrastructure on the contest account. Idempotent: safe to re-run; existing resources are kept.
# Run from the repo root in CloudShell:  source infra/node22.sh && bash infra/setup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

say() { echo "▸ $*"; }

# ---------- DynamoDB: single table + GSI1 (PLAN.md §5) ----------
if aws dynamodb describe-table --table-name "$TABLE_NAME" >/dev/null 2>&1; then
  say "table $TABLE_NAME exists"
else
  say "creating table $TABLE_NAME"
  aws dynamodb create-table --table-name "$TABLE_NAME" --billing-mode PAY_PER_REQUEST \
    --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S \
      AttributeName=gsi1pk,AttributeType=S AttributeName=gsi1sk,AttributeType=S \
    --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE \
    --global-secondary-indexes 'IndexName=GSI1,KeySchema=[{AttributeName=gsi1pk,KeyType=HASH},{AttributeName=gsi1sk,KeyType=RANGE}],Projection={ProjectionType=ALL}' \
    >/dev/null
  aws dynamodb wait table-exists --table-name "$TABLE_NAME"
fi

# ---------- Cognito user pool + web client (no identity pool: it needs IAM roles) ----------
USER_POOL_ID=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='$USER_POOL_NAME'].Id | [0]" --output text)
if [ "$USER_POOL_ID" = "None" ]; then
  say "creating user pool $USER_POOL_NAME"
  USER_POOL_ID=$(aws cognito-idp create-user-pool --pool-name "$USER_POOL_NAME" \
    --policies 'PasswordPolicy={MinimumLength=8,RequireUppercase=false,RequireLowercase=false,RequireNumbers=false,RequireSymbols=false}' \
    --admin-create-user-config AllowAdminCreateUserOnly=true \
    --query UserPool.Id --output text)
else
  say "user pool $USER_POOL_NAME exists ($USER_POOL_ID)"
fi
# Self sign-up with a verified email and password recovery by email (REFINEMENT.md). Cognito sends the codes from
# its own sender (COGNITO_DEFAULT, ~50 emails a day), so no SES. The email is the username, so it is the userId.
# update-user-pool resets whatever it isn't given, so the password policy is repeated here.
say "user pool: self sign-up, email verification and recovery"
aws cognito-idp update-user-pool --user-pool-id "$USER_POOL_ID" \
  --policies 'PasswordPolicy={MinimumLength=8,RequireUppercase=false,RequireLowercase=false,RequireNumbers=false,RequireSymbols=false}' \
  --auto-verified-attributes email \
  --admin-create-user-config AllowAdminCreateUserOnly=false \
  --account-recovery-setting 'RecoveryMechanisms=[{Priority=1,Name=verified_email}]' \
  --email-configuration EmailSendingAccount=COGNITO_DEFAULT \
  --verification-message-template '{"DefaultEmailOption":"CONFIRM_WITH_CODE","EmailSubject":"Mã xác nhận Giftie / Giftie code","EmailMessage":"Mã xác nhận Giftie của bạn là {####}. Your Giftie code is {####}."}' \
  >/dev/null
USER_POOL_CLIENT_ID=$(aws cognito-idp list-user-pool-clients --user-pool-id "$USER_POOL_ID" --max-results 60 \
  --query "UserPoolClients[?ClientName=='$USER_POOL_CLIENT_NAME'].ClientId | [0]" --output text)
if [ "$USER_POOL_CLIENT_ID" = "None" ]; then
  say "creating user pool client $USER_POOL_CLIENT_NAME"
  USER_POOL_CLIENT_ID=$(aws cognito-idp create-user-pool-client --user-pool-id "$USER_POOL_ID" --client-name "$USER_POOL_CLIENT_NAME" \
    --no-generate-secret --explicit-auth-flows ALLOW_USER_SRP_AUTH ALLOW_USER_PASSWORD_AUTH ALLOW_REFRESH_TOKEN_AUTH \
    --prevent-user-existence-errors ENABLED --query UserPoolClient.ClientId --output text)
fi

# ---------- DynamoDB TTL: conversations, traces and rate counters expire on their own (B4.11e) ----------
if [ "$(aws dynamodb describe-time-to-live --table-name "$TABLE_NAME" --query TimeToLiveDescription.TimeToLiveStatus --output text)" != ENABLED ]; then
  say "enabling TTL on attribute ttl"
  aws dynamodb update-time-to-live --table-name "$TABLE_NAME" --time-to-live-specification Enabled=true,AttributeName=ttl >/dev/null
fi

# ---------- Backups: point-in-time recovery, 35 days (infra/backup.sh restores and snapshots) ----------
if [ "$(aws dynamodb describe-continuous-backups --table-name "$TABLE_NAME" \
    --query ContinuousBackupsDescription.PointInTimeRecoveryDescription.PointInTimeRecoveryStatus --output text)" != ENABLED ]; then
  say "enabling point-in-time recovery"
  aws dynamodb update-continuous-backups --table-name "$TABLE_NAME" \
    --point-in-time-recovery-specification PointInTimeRecoveryEnabled=true >/dev/null
fi

# ---------- Bedrock guardrail for chat input and card text (B2.8). The Lambda role may apply it. If creating it is
# refused, the code falls back to its denylist + Nova Micro check (backend/shared/moderation.ts). Input filters
# are milder than output ones: a false positive on a chat message ends the whole turn, a flagged card option is
# only dropped ----------
GUARDRAIL_ID=$(aws bedrock list-guardrails --query "guardrails[?name=='giftie-content'].id | [0]" --output text 2>/dev/null || echo None)
if [ "$GUARDRAIL_ID" = "None" ] || [ -z "$GUARDRAIL_ID" ]; then
  say "creating guardrail giftie-content"
  GUARDRAIL_ID=$(aws bedrock create-guardrail --name giftie-content \
    --blocked-input-messaging "Mình không giúp được việc này." \
    --blocked-outputs-messaging "Lời chúc này chưa phù hợp." \
    --content-policy-config '{"filtersConfig":[
      {"type":"HATE","inputStrength":"MEDIUM","outputStrength":"HIGH"},
      {"type":"INSULTS","inputStrength":"LOW","outputStrength":"HIGH"},
      {"type":"SEXUAL","inputStrength":"MEDIUM","outputStrength":"HIGH"},
      {"type":"VIOLENCE","inputStrength":"MEDIUM","outputStrength":"HIGH"},
      {"type":"MISCONDUCT","inputStrength":"MEDIUM","outputStrength":"HIGH"},
      {"type":"PROMPT_ATTACK","inputStrength":"MEDIUM","outputStrength":"NONE"}]}' \
    --query guardrailId --output text 2>/dev/null || echo "")
  [ -z "$GUARDRAIL_ID" ] && say "guardrail not allowed here: using the built-in denylist + Nova Micro check"
else
  say "guardrail giftie-content exists ($GUARDRAIL_ID)"
fi

# ---------- Lambdas + public Function URLs ----------
(cd backend && npm install --no-audit --no-fund --silent && node build.mjs)
# Prompt caching (a cache point after the fixed system prompt): on since 29/11, checked live (cacheReadInputTokens 5–18k per turn). PROMPT_CACHE=off bash infra/setup.sh turns it off
ENV_VARS="Variables={TABLE_NAME=$TABLE_NAME,USER_POOL_ID=$USER_POOL_ID,USER_POOL_CLIENT_ID=$USER_POOL_CLIENT_ID${GUARDRAIL_ID:+,GUARDRAIL_ID=$GUARDRAIL_ID},PROMPT_CACHE=${PROMPT_CACHE:-on}}"

ensure_function() { # name in build.mjs, invoke mode (NONE: no Function URL), timeout (s)
  local name=$1 mode=$2 timeout=${3:-30} fn
  fn=$(fn_name "$name")
  if aws lambda get-function --function-name "$fn" >/dev/null 2>&1; then
    say "function $fn exists (code updates go through infra/deploy.sh)"
    aws lambda update-function-configuration --function-name "$fn" --environment "$ENV_VARS" --timeout "$timeout" >/dev/null
  else
    say "creating function $fn"
    aws lambda create-function --function-name "$fn" --runtime nodejs22.x --architectures arm64 \
      --handler index.handler --role "$LAMBDA_ROLE_ARN" --zip-file "fileb://backend/dist/$name.zip" \
      --timeout "$timeout" --memory-size 512 --environment "$ENV_VARS" >/dev/null
  fi
  aws lambda wait function-active-v2 --function-name "$fn"
  aws lambda wait function-updated-v2 --function-name "$fn"

  [ "$mode" = NONE ] && return
  if ! aws lambda get-function-url-config --function-name "$fn" >/dev/null 2>&1; then
    say "creating Function URL for $fn ($mode)"
    aws lambda create-function-url-config --function-name "$fn" --auth-type NONE --invoke-mode "$mode" \
      --cors '{"AllowOrigins":["*"],"AllowMethods":["*"],"AllowHeaders":["authorization","content-type"],"MaxAge":3600}' >/dev/null
    # Public URL needs both permissions. Requests are authenticated in code with the Cognito JWT.
    aws lambda add-permission --function-name "$fn" --statement-id public-url --action lambda:InvokeFunctionUrl \
      --principal '*' --function-url-auth-type NONE >/dev/null
    aws lambda add-permission --function-name "$fn" --statement-id public-invoke --action lambda:InvokeFunction \
      --principal '*' >/dev/null
  fi
}
ensure_function api BUFFERED
API_URL=$(aws lambda get-function-url-config --function-name "$(fn_name api)" --query FunctionUrl --output text)
API_URL=${API_URL%/}
# The agent streams NDJSON; up to 8 model calls per turn, so a longer timeout
ensure_function agent RESPONSE_STREAM 90
AGENT_URL=$(aws lambda get-function-url-config --function-name "$(fn_name agent)" --query FunctionUrl --output text)
# The web app talks to the real API and agent. To fall back to the in-browser mocks (and the scripted agent),
# e.g. if the backend breaks during judging: USE_MOCKS=true bash infra/setup.sh && bash infra/deploy-web.sh
USE_MOCKS=${USE_MOCKS:-false}
[ "$USE_MOCKS" = true ] && WEB_AGENT_URL= || WEB_AGENT_URL=$AGENT_URL

# ---------- Worker: runs due Jobs every minute (PLAN.md §4.4). An EventBridge rule, not EventBridge Scheduler:
# a rule invoking Lambda only needs a resource permission on the function, no IAM role ----------
ensure_function worker NONE 60
WORKER_ARN=$(aws lambda get-function --function-name "$(fn_name worker)" --query Configuration.FunctionArn --output text)
RULE_NAME=$(fn_name worker)-every-minute
RULE_ARN=$(aws events put-rule --name "$RULE_NAME" --schedule-expression 'rate(1 minute)' --state ENABLED \
  --description 'Runs due Giftie jobs (infra/setup.sh)' --query RuleArn --output text)
if ! aws lambda get-policy --function-name "$(fn_name worker)" 2>/dev/null | grep -q events-every-minute; then
  say "letting $RULE_NAME invoke the worker"
  aws lambda add-permission --function-name "$(fn_name worker)" --statement-id events-every-minute \
    --action lambda:InvokeFunction --principal events.amazonaws.com --source-arn "$RULE_ARN" >/dev/null
fi
aws events put-targets --rule "$RULE_NAME" --targets "Id=worker,Arn=$WORKER_ARN" >/dev/null
say "rule $RULE_NAME → $(fn_name worker)"

# ---------- Amplify Hosting app (frontend only, manual deploys via infra/deploy-web.sh) ----------
AMPLIFY_APP_ID=$(aws amplify list-apps --query "apps[?name=='$AMPLIFY_APP_NAME'].appId | [0]" --output text)
# SPA routing: every path without a file extension serves index.html
SPA_RULES='[{"source":"</^[^.]+$|\\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|woff|woff2|ttf|map|json|webmanifest|webp)$)([^.]+$)/>","target":"/index.html","status":"200"}]'
if [ "$AMPLIFY_APP_ID" = "None" ]; then
  say "creating Amplify Hosting app $AMPLIFY_APP_NAME"
  AMPLIFY_APP_ID=$(aws amplify create-app --name "$AMPLIFY_APP_NAME" --platform WEB \
    --custom-rules "$SPA_RULES" --query app.appId --output text)
else
  say "Amplify app $AMPLIFY_APP_NAME exists ($AMPLIFY_APP_ID)"
  aws amplify update-app --app-id "$AMPLIFY_APP_ID" --custom-rules "$SPA_RULES" >/dev/null
fi
if ! aws amplify get-branch --app-id "$AMPLIFY_APP_ID" --branch-name "$AMPLIFY_BRANCH" >/dev/null 2>&1; then
  say "creating branch $AMPLIFY_BRANCH"
  aws amplify create-branch --app-id "$AMPLIFY_APP_ID" --branch-name "$AMPLIFY_BRANCH" --stage PRODUCTION >/dev/null
fi
WEB_URL="https://$AMPLIFY_BRANCH.$AMPLIFY_APP_ID.amplifyapp.com"

# ---------- Link previews (B4.7): the share Lambda serves index.html with Open Graph tags for /c/* and /g/*.
# Amplify proxies those paths to it (a 200 rewrite to an external URL), ahead of the SPA rule ----------
ENV_VARS="${ENV_VARS%\}},WEB_URL=$WEB_URL}"
ensure_function share BUFFERED 10

# ---------- Gift email (REFINEMENT.md): the api sends it after payment through an email API (the Lambda role
# can't use SES). Give the key once, from CloudShell, never in the repo:
#   EMAIL_API_KEY=... EMAIL_FROM=you@example.com [EMAIL_PROVIDER=brevo|resend] bash infra/setup.sh
# Re-running setup without them keeps what the api already has. The api also needs WEB_URL for the card link. ----------
api_env() { aws lambda get-function-configuration --function-name "$(fn_name api)" --query "Environment.Variables.$1" --output text 2>/dev/null | grep -v '^None$' || true; }
EMAIL_API_KEY=${EMAIL_API_KEY:-$(api_env EMAIL_API_KEY)}
EMAIL_FROM=${EMAIL_FROM:-$(api_env EMAIL_FROM)}
EMAIL_PROVIDER=${EMAIL_PROVIDER:-$(api_env EMAIL_PROVIDER)}
API_ENV="${ENV_VARS%\}}${EMAIL_API_KEY:+,EMAIL_API_KEY=$EMAIL_API_KEY}${EMAIL_FROM:+,EMAIL_FROM=$EMAIL_FROM}${EMAIL_PROVIDER:+,EMAIL_PROVIDER=$EMAIL_PROVIDER}}"
ENV_VARS="$API_ENV" ensure_function api BUFFERED
[ -n "$EMAIL_API_KEY" ] && say "gift email: on (${EMAIL_PROVIDER:-brevo}, from $EMAIL_FROM)" || say "gift email: off (no EMAIL_API_KEY)"
SHARE_URL=$(aws lambda get-function-url-config --function-name "$(fn_name share)" --query FunctionUrl --output text)
SHARE_URL=${SHARE_URL%/}
SHARE_RULES="[{\"source\":\"/c/<*>\",\"target\":\"$SHARE_URL/c/<*>\",\"status\":\"200\"},{\"source\":\"/g/<*>\",\"target\":\"$SHARE_URL/g/<*>\",\"status\":\"200\"},${SPA_RULES#[}"
aws amplify update-app --app-id "$AMPLIFY_APP_ID" --custom-rules "$SHARE_RULES" >/dev/null
say "previews: /c/* and /g/* → $(fn_name share)"

# ---------- Output ----------
cat > .env.production.local <<EOF
VITE_USER_POOL_ID=$USER_POOL_ID
VITE_USER_POOL_CLIENT_ID=$USER_POOL_CLIENT_ID
VITE_API_URL=$API_URL
VITE_AGENT_URL=$WEB_AGENT_URL
VITE_MOCK_API=$USE_MOCKS
EOF
echo
echo "Done. Values for .env.local (also written to .env.production.local for infra/deploy-web.sh):"
cat .env.production.local
echo
echo "Health check: $API_URL/health"
curl -s "$API_URL/health"; echo
echo "Agent:        $AGENT_URL   (check it with: bash infra/smoke-agent.sh)"
echo "Web app:      $WEB_URL   (deploy it with: bash infra/deploy-web.sh)"
