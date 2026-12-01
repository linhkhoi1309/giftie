#!/bin/bash
# Operations (REFINEMENT.md §5): log retention, metrics from the app's log lines, a CloudWatch dashboard and
# alarms. Idempotent: every call overwrites the same names. No IAM roles needed.
# Run from the repo root in CloudShell:  bash infra/monitoring.sh
# Alarms have no actions for now (they show on the dashboard). To get emails later, create an SNS topic, subscribe
# the address and re-run with ALARM_TOPIC_ARN=arn:aws:sns:… bash infra/monitoring.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source infra/config.sh
check_account

say() { echo "▸ $*"; }
FUNCTIONS=(api agent worker share)
NS=Giftie
DASHBOARD=giftie
ACTIONS=()
[ -n "${ALARM_TOPIC_ARN:-}" ] && ACTIONS=(--alarm-actions "$ALARM_TOPIC_ARN" --ok-actions "$ALARM_TOPIC_ARN")

log_group() { echo "/aws/lambda/$(fn_name "$1")"; }

# ---------- Log retention: 30 days, like the chats themselves (backend/agent/guards.ts RETENTION_DAYS) ----------
for f in "${FUNCTIONS[@]}"; do
  lg=$(log_group "$f")
  aws logs create-log-group --log-group-name "$lg" 2>/dev/null || true
  aws logs put-retention-policy --log-group-name "$lg" --retention-in-days 30
done
say "log retention: 30 days on ${#FUNCTIONS[@]} log groups"

# ---------- Metrics from the app's one-line JSON logs ----------
# Lambda's default text format puts "timestamp requestId LEVEL" before each JSON line, so the filters match the
# exact `"msg":"…"` phrase (closing quote included: "agent turn" must not match "agent turn failed").
metric() { # log group (function), metric name, msg
  local pattern="\"\\\"msg\\\":\\\"$3\\\"\""
  aws logs put-metric-filter --log-group-name "$(log_group "$1")" --filter-name "giftie-$2" --filter-pattern "$pattern" \
    --metric-transformations "metricName=$2,metricNamespace=$NS,metricValue=1,defaultValue=0"
}
metric agent AgentTurns 'agent turn'
metric agent AgentTurnFailed 'agent turn failed'
metric agent ToolFailed 'tool failed'
metric agent ModelFallback 'agent model refused, using fallback'
metric worker JobFailed 'job failed'
metric api AutoBuyFailed 'auto-buy failed'
metric worker AutoBuyFailed 'auto-buy failed'
metric api GiftEmailFailed 'gift email failed'
metric api Unhandled 'unhandled'
say "metric filters → namespace $NS"

# ---------- Alarms (state only unless ALARM_TOPIC_ARN is set) ----------
ALARMS=()
alarm() { # name, then put-metric-alarm arguments
  local name="giftie-$1"
  shift
  aws cloudwatch put-metric-alarm --alarm-name "$name" "${ACTIONS[@]}" "$@"
  ALARMS+=("arn:aws:cloudwatch:$AWS_REGION:$ACCOUNT_ID:alarm:$name")
}
for f in "${FUNCTIONS[@]}"; do
  alarm "$f-errors" --alarm-description "$(fn_name "$f") threw errors (unhandled exceptions, timeouts)" \
    --namespace AWS/Lambda --metric-name Errors --dimensions "Name=FunctionName,Value=$(fn_name "$f")" \
    --statistic Sum --period 300 --evaluation-periods 1 --threshold 1 --comparison-operator GreaterThanOrEqualToThreshold \
    --treat-missing-data notBreaching
done
alarm lambda-throttled --alarm-description "Lambda refused invocations: the account's 10-concurrency limit was hit" \
  --namespace AWS/Lambda --metric-name Throttles --statistic Sum --period 300 --evaluation-periods 1 --threshold 1 \
  --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching
alarm concurrency-near-limit --alarm-description "8+ Lambdas running at once (account limit 10): chats are about to be refused" \
  --namespace AWS/Lambda --metric-name ConcurrentExecutions --statistic Maximum --period 60 --evaluation-periods 1 \
  --threshold 8 --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching
alarm agent-slow --alarm-description "Agent turns p95 over 60 s (the turn budget): Bedrock slow or throttled" \
  --namespace AWS/Lambda --metric-name Duration --dimensions "Name=FunctionName,Value=$(fn_name agent)" \
  --extended-statistic p95 --period 300 --evaluation-periods 3 --datapoints-to-alarm 2 --threshold 60000 \
  --comparison-operator GreaterThanThreshold --treat-missing-data notBreaching
alarm agent-turn-failures --alarm-description "3+ agent turns failed in 5 minutes" \
  --namespace "$NS" --metric-name AgentTurnFailed --statistic Sum --period 300 --evaluation-periods 1 --threshold 3 \
  --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching
alarm worker-stopped --alarm-description "The every-minute worker hasn't run for 10 minutes: reminders, deliveries and fund deadlines are stuck" \
  --namespace AWS/Lambda --metric-name Invocations --dimensions "Name=FunctionName,Value=$(fn_name worker)" \
  --statistic Sum --period 300 --evaluation-periods 2 --threshold 1 --comparison-operator LessThanThreshold \
  --treat-missing-data breaching
alarm job-failures --alarm-description "A background job failed (delivery step, fund deadline or reminder)" \
  --namespace "$NS" --metric-name JobFailed --statistic Sum --period 300 --evaluation-periods 1 --threshold 1 \
  --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching
alarm auto-buy-failures --alarm-description "A group fund reached 100% but buying its gift failed" \
  --namespace "$NS" --metric-name AutoBuyFailed --statistic Sum --period 300 --evaluation-periods 1 --threshold 1 \
  --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching
alarm api-unhandled --alarm-description "The api returned 500 (an unhandled error)" \
  --namespace "$NS" --metric-name Unhandled --statistic Sum --period 300 --evaluation-periods 1 --threshold 1 \
  --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching
alarm gift-email-failures --alarm-description "Gift emails to recipients are failing (email API key, sender or quota)" \
  --namespace "$NS" --metric-name GiftEmailFailed --statistic Sum --period 3600 --evaluation-periods 1 --threshold 1 \
  --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching
alarm dynamodb-throttled --alarm-description "DynamoDB throttled reads or writes on the giftie table" \
  --metrics "[
    {\"Id\":\"r\",\"ReturnData\":false,\"MetricStat\":{\"Metric\":{\"Namespace\":\"AWS/DynamoDB\",\"MetricName\":\"ReadThrottleEvents\",\"Dimensions\":[{\"Name\":\"TableName\",\"Value\":\"$TABLE_NAME\"}]},\"Period\":300,\"Stat\":\"Sum\"}},
    {\"Id\":\"w\",\"ReturnData\":false,\"MetricStat\":{\"Metric\":{\"Namespace\":\"AWS/DynamoDB\",\"MetricName\":\"WriteThrottleEvents\",\"Dimensions\":[{\"Name\":\"TableName\",\"Value\":\"$TABLE_NAME\"}]},\"Period\":300,\"Stat\":\"Sum\"}},
    {\"Id\":\"t\",\"Expression\":\"FILL(r,0)+FILL(w,0)\",\"Label\":\"throttled\",\"ReturnData\":true}]" \
  --evaluation-periods 1 --threshold 1 --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching
say "${#ALARMS[@]} alarms$([ -n "${ALARM_TOPIC_ARN:-}" ] && echo " → $ALARM_TOPIC_ARN" || echo " (no notifications; see the dashboard)")"

# ---------- Dashboard ----------
fns_metric() { # metric name, stat → one line per function
  local out=() f
  for f in "${FUNCTIONS[@]}"; do out+=("[\"AWS/Lambda\",\"$1\",\"FunctionName\",\"$(fn_name "$f")\",{\"stat\":\"$2\",\"label\":\"$f\"}]"); done
  (IFS=,; echo "${out[*]}")
}
widget() { # x, y, w, h, title, metrics json, extra properties
  echo "{\"type\":\"metric\",\"x\":$1,\"y\":$2,\"width\":$3,\"height\":$4,\"properties\":{\"title\":\"$5\",\"region\":\"$AWS_REGION\",\"view\":\"timeSeries\",\"period\":300,\"metrics\":[$6]${7:+,$7}}}"
}
alarm_list=$(printf '"%s",' "${ALARMS[@]}")
custom() { echo "[\"$NS\",\"$1\",{\"stat\":\"Sum\",\"label\":\"$2\"}]"; }
LOGS="'$(log_group agent)' | '$(log_group api)' | '$(log_group worker)'"
BODY=$(cat <<EOF
{"widgets":[
{"type":"alarm","x":0,"y":0,"width":24,"height":4,"properties":{"title":"Alarms","alarms":[${alarm_list%,}],"sortBy":"stateUpdatedTimestamp"}},
$(widget 0 4 8 6 "Invocations" "$(fns_metric Invocations Sum)"),
$(widget 8 4 8 6 "Errors" "$(fns_metric Errors Sum)"),
$(widget 16 4 8 6 "Throttles" "$(fns_metric Throttles Sum)"),
$(widget 0 10 8 6 "Duration p95 (ms)" "$(fns_metric Duration p95)" "\"yAxis\":{\"left\":{\"min\":0}},\"annotations\":{\"horizontal\":[{\"label\":\"turn budget 60 s\",\"value\":60000}]}"),
$(widget 8 10 8 6 "Concurrent executions (account limit 10)" "[\"AWS/Lambda\",\"ConcurrentExecutions\",{\"stat\":\"Maximum\",\"period\":60}]" "\"yAxis\":{\"left\":{\"min\":0,\"max\":11}},\"annotations\":{\"horizontal\":[{\"label\":\"limit\",\"value\":10,\"color\":\"#d62728\"}]}"),
$(widget 16 10 8 6 "Agent turns" "$(custom AgentTurns turns),$(custom AgentTurnFailed failed),$(custom ToolFailed 'tool failed'),$(custom ModelFallback 'model fallback')"),
$(widget 0 16 8 6 "Background and money" "$(custom JobFailed 'job failed'),$(custom AutoBuyFailed 'auto-buy failed'),$(custom Unhandled 'api 500'),$(custom GiftEmailFailed 'gift email failed')"),
$(widget 8 16 8 6 "Bedrock (Nova)" "[{\"expression\":\"SEARCH('{AWS/Bedrock,ModelId} MetricName=\\\"Invocations\\\"', 'Sum', 300)\",\"id\":\"inv\",\"label\":\"\"}],[{\"expression\":\"SEARCH('{AWS/Bedrock,ModelId} MetricName=\\\"InvocationThrottles\\\"', 'Sum', 300)\",\"id\":\"thr\",\"label\":\"throttled\"}]"),
$(widget 16 16 8 6 "DynamoDB $TABLE_NAME" "[\"AWS/DynamoDB\",\"ConsumedReadCapacityUnits\",\"TableName\",\"$TABLE_NAME\",{\"stat\":\"Sum\",\"label\":\"read units\"}],[\"AWS/DynamoDB\",\"ConsumedWriteCapacityUnits\",\"TableName\",\"$TABLE_NAME\",{\"stat\":\"Sum\",\"label\":\"write units\"}],[\"AWS/DynamoDB\",\"ReadThrottleEvents\",\"TableName\",\"$TABLE_NAME\",{\"stat\":\"Sum\",\"label\":\"read throttles\"}],[\"AWS/DynamoDB\",\"WriteThrottleEvents\",\"TableName\",\"$TABLE_NAME\",{\"stat\":\"Sum\",\"label\":\"write throttles\"}]"),
{"type":"log","x":0,"y":22,"width":24,"height":7,"properties":{"title":"Recent failures (agent, api, worker)","region":"$AWS_REGION","view":"table","query":"SOURCE $LOGS | fields @timestamp, @log, @message | filter @message like /failed|unhandled|refused|Task timed out|ERROR/ | sort @timestamp desc | limit 30"}}
]}
EOF
)
echo "$BODY" | python3 -m json.tool >/dev/null || { echo "dashboard JSON is invalid" >&2; exit 1; }
aws cloudwatch put-dashboard --dashboard-name "$DASHBOARD" --dashboard-body "$BODY" --query 'DashboardValidationMessages' --output text
say "dashboard: https://$AWS_REGION.console.aws.amazon.com/cloudwatch/home?region=$AWS_REGION#dashboards/dashboard/$DASHBOARD"
