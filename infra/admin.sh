#!/bin/bash
# Admins for the /admin dashboard (SPEC §5.22): accounts in the Cognito group "admin". The app reads the group from
# the access token, so the person signs out and in again after a change.
# Usage (CloudShell, repo root):
#   bash infra/admin.sh you@example.com            # make an account an admin (the username is the email; demo: khoi)
#   bash infra/admin.sh --remove you@example.com   # take it away
#   bash infra/admin.sh --list                     # who is admin
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

POOL=$(aws cognito-idp list-user-pools --max-results 60 --query "UserPools[?Name=='$USER_POOL_NAME'].Id | [0]" --output text)
[ "$POOL" = "None" ] && { echo "No user pool $USER_POOL_NAME: run infra/setup.sh first" >&2; exit 1; }
aws cognito-idp get-group --user-pool-id "$POOL" --group-name admin >/dev/null 2>&1 ||
  aws cognito-idp create-group --user-pool-id "$POOL" --group-name admin --description "Giftie admin dashboard" >/dev/null

case "${1:-}" in
  --list)
    aws cognito-idp list-users-in-group --user-pool-id "$POOL" --group-name admin --query 'Users[].Username' --output text
    ;;
  --remove)
    user=$(echo "${2:?usage: admin.sh --remove <email>}" | tr '[:upper:]' '[:lower:]')
    aws cognito-idp admin-remove-user-from-group --user-pool-id "$POOL" --username "$user" --group-name admin
    echo "▸ $user is no longer an admin (takes effect at their next sign-in)"
    ;;
  ""|-*)
    echo "usage: bash infra/admin.sh <email> | --remove <email> | --list" >&2
    exit 1
    ;;
  *)
    user=$(echo "$1" | tr '[:upper:]' '[:lower:]')
    aws cognito-idp admin-add-user-to-group --user-pool-id "$POOL" --username "$user" --group-name admin
    echo "▸ $user is an admin: sign out and in again, then Settings → Quản trị (or /admin)"
    ;;
esac
