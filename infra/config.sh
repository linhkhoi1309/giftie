# Shared names for the infra scripts. Sourced, not run.
export AWS_REGION=ap-southeast-1
export AWS_DEFAULT_REGION=$AWS_REGION
ACCOUNT_ID=968055598158
LAMBDA_ROLE_ARN=arn:aws:iam::$ACCOUNT_ID:role/hackathon-bedrock-lambda   # pre-made by the organisers (PLAN.md §2.1)

# The table the app uses: giftie, or a restored copy chosen with `infra/backup.sh use` (kept in CloudShell's home).
# An explicit TABLE_NAME=… in the environment wins.
TABLE_NAME=${TABLE_NAME:-$(cat ~/.giftie-table 2>/dev/null || echo giftie)}
USER_POOL_NAME=giftie-users
USER_POOL_CLIENT_NAME=giftie-web
AMPLIFY_APP_NAME=giftie
AMPLIFY_BRANCH=main

# Lambda functions: name in backend/build.mjs → AWS function name
fn_name() { echo "giftie-$1"; }

# Refuse to run against any other account (the laptop's CLI points at a personal account).
check_account() {
  local actual
  actual=$(aws sts get-caller-identity --query Account --output text) || exit 1
  if [ "$actual" != "$ACCOUNT_ID" ]; then
    echo "Wrong AWS account: $actual (expected the contest account $ACCOUNT_ID). Run this from CloudShell." >&2
    exit 1
  fi
}
