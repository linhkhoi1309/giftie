#!/bin/bash
# Database backups (docs/SPEC.md §7). DynamoDB's own backups, no IAM role needed:
#   - point-in-time recovery (PITR): a continuous backup kept 35 days; restore to any second in that window
#   - snapshots: named on-demand backups that never expire (e.g. "before-judging")
# A restore always creates a NEW table; `use` points the app at it (and back), so nothing is overwritten.
# Usage (CloudShell, repo root):
#   bash infra/backup.sh status                     # PITR on? restorable window, snapshots, which table the app uses
#   bash infra/backup.sh enable                     # turn PITR on (setup.sh does this too)
#   bash infra/backup.sh snapshot [label]           # on-demand backup giftie-<date>-<label>
#   bash infra/backup.sh restore <snapshot-name>    # new table giftie-r-<date> from a snapshot
#   bash infra/backup.sh restore 2026-12-03T09:00:00+07:00   # new table from a point in time (PITR)
#   bash infra/backup.sh use <table>                # point the app at a table (giftie to go back); undone if it fails
#   bash infra/backup.sh drop <table>               # delete a restored table you no longer need (never `giftie`)
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

ORIGINAL=giftie
stamp() { TZ=Asia/Ho_Chi_Minh date +%Y%m%d-%H%M; }
count() { aws dynamodb scan --table-name "$1" --select COUNT --query Count --output text; }

case "${1:-status}" in
  status)
    echo "▸ the app uses table: $TABLE_NAME"
    aws dynamodb describe-continuous-backups --table-name "$TABLE_NAME" \
      --query 'ContinuousBackupsDescription.PointInTimeRecoveryDescription.[PointInTimeRecoveryStatus,EarliestRestorableDateTime,LatestRestorableDateTime]' \
      --output text | awk '{ print "▸ point-in-time recovery: " $1 (NF > 1 ? "  (restorable from " $2 " to " $3 ")" : "") }'
    echo "▸ snapshots:"
    aws dynamodb list-backups --table-name "$TABLE_NAME" \
      --query 'BackupSummaries[].[BackupName,BackupCreationDateTime,BackupStatus,BackupSizeBytes]' --output table
    ;;

  enable)
    aws dynamodb update-continuous-backups --table-name "$TABLE_NAME" \
      --point-in-time-recovery-specification PointInTimeRecoveryEnabled=true >/dev/null
    echo "▸ point-in-time recovery is on for $TABLE_NAME (35 days)"
    ;;

  snapshot)
    name="$TABLE_NAME-$(stamp)${2:+-$2}"
    arn=$(aws dynamodb create-backup --table-name "$TABLE_NAME" --backup-name "$name" --query BackupDetails.BackupArn --output text)
    echo "▸ snapshot $name"
    echo "  $arn"
    ;;

  restore)
    from=${2:?usage: backup.sh restore <snapshot-name | ISO time>}
    target="$ORIGINAL-r-$(stamp)"
    if [[ $from =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T ]]; then
      echo "▸ restoring $TABLE_NAME as it was at $from into $target"
      aws dynamodb restore-table-to-point-in-time --source-table-name "$TABLE_NAME" --target-table-name "$target" \
        --restore-date-time "$from" --billing-mode-override PAY_PER_REQUEST >/dev/null
    else
      arn=$(aws dynamodb list-backups --query "BackupSummaries[?BackupName=='$from'].BackupArn | [0]" --output text)
      [ "$arn" != "None" ] || { echo "No snapshot called $from (bash infra/backup.sh status lists them)" >&2; exit 1; }
      echo "▸ restoring snapshot $from into $target"
      aws dynamodb restore-table-from-backup --target-table-name "$target" --backup-arn "$arn" \
        --billing-mode-override PAY_PER_REQUEST >/dev/null
    fi
    echo "  waiting for the table (a few minutes)…"
    aws dynamodb wait table-exists --table-name "$target"
    until [ "$(aws dynamodb describe-table --table-name "$target" --query Table.TableStatus --output text)" = ACTIVE ]; do sleep 10; done
    echo "▸ $target is ready: $(count "$target") items (the live table has $(count "$TABLE_NAME"))"
    echo "  To switch the app to it: bash infra/backup.sh use $target"
    ;;

  use)
    target=${2:?usage: backup.sh use <table>}
    aws dynamodb describe-table --table-name "$target" >/dev/null || { echo "No table $target" >&2; exit 1; }
    previous=$TABLE_NAME
    switch() {
      # The table the scripts and the Lambdas use lives in ~/.giftie-table (CloudShell's home survives sessions);
      # setup.sh re-applies the Lambdas' TABLE_NAME and turns on TTL and PITR for that table
      if [ "$1" = "$ORIGINAL" ]; then rm -f ~/.giftie-table; else echo "$1" > ~/.giftie-table; fi
      TABLE_NAME=$1 bash infra/setup.sh >/tmp/backup-use.log 2>&1
    }
    echo "▸ pointing the app at $target (was $previous)"
    switch "$target"
    if bash infra/check-judge-accounts.sh >/tmp/backup-check.log 2>&1; then
      echo "▸ the app now reads and writes $target"
    else
      echo "✗ the app can't use $target (see /tmp/backup-check.log): switching back to $previous" >&2
      switch "$previous"
      exit 1
    fi
    ;;

  drop)
    target=${2:?usage: backup.sh drop <table>}
    [ "$target" != "$ORIGINAL" ] && [ "$target" != "$TABLE_NAME" ] || { echo "Refusing to delete $target: it's the original or the one in use" >&2; exit 1; }
    [[ $target == "$ORIGINAL"-r-* ]] || { echo "Only restored tables ($ORIGINAL-r-…) can be dropped here" >&2; exit 1; }
    aws dynamodb delete-table --table-name "$target" >/dev/null
    echo "▸ deleted $target"
    ;;

  *)
    sed -n 2,14p "$0"
    exit 1
    ;;
esac
