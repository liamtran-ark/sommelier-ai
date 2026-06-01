#!/usr/bin/env bash
#
# latency-test.sh — measure AI Sommelier response latency manually.
#
# Reports two numbers per request:
#   TTFT  = time to first byte ≈ time-to-first-token (what the user feels as "is it alive?")
#   TOTAL = full streamed response time
#
# Usage:
#   ./scripts/latency-test.sh                            # local dev (http://localhost:4000)
#   ./scripts/latency-test.sh https://thechathouse.vn    # production
#   RUNS=5 ./scripts/latency-test.sh https://thechathouse.vn
#
# Run it against PROD before and after the sin1 region deploy to quantify the win.

BASE="${1:-${BASE:-http://localhost:4000}}"
URL="$BASE/api/chat"
RUNS="${RUNS:-3}"   # repeats per scenario

# Representative payloads across the signal taxonomy. None contain double quotes,
# so they embed directly into JSON — no escaping needed.
NAMES=(
  "LOW-signal   (greeting)"
  "MEDIUM-signal (knowledge Q)"
  "HIGH-signal  (food+budget → cards)"
)
MSGS=(
  "chào em"
  "vang đỏ khác vang trắng thế nào?"
  "tư vấn vang cho bò bít tết tối nay 800k"
)

printf "\nTarget: %s   (%d run(s) per scenario)\n\n" "$URL" "$RUNS"
printf "%-38s | %8s | %8s\n" "scenario" "TTFT" "TOTAL"
printf -- "------------------------------------------------------------------\n"

for i in "${!MSGS[@]}"; do
  body="{\"message\":\"${MSGS[$i]}\",\"history\":[],\"deviceId\":\"latency-test\",\"source\":\"direct\"}"
  ttft_sum=0; total_sum=0
  for _ in $(seq 1 "$RUNS"); do
    out=$(curl -sN -X POST "$URL" \
      -H "Content-Type: application/json" \
      -d "$body" -o /dev/null \
      -w '%{time_starttransfer} %{time_total}' --max-time 60)
    ttft=${out% *}; total=${out#* }
    printf "%-38s | %7ss | %7ss\n" "${NAMES[$i]}" "$ttft" "$total"
    ttft_sum=$(awk "BEGIN{print $ttft_sum+$ttft}")
    total_sum=$(awk "BEGIN{print $total_sum+$total}")
  done
  if [ "$RUNS" -gt 1 ]; then
    ttft_avg=$(awk "BEGIN{print $ttft_sum/$RUNS}")
    total_avg=$(awk "BEGIN{print $total_sum/$RUNS}")
    printf "%-38s | %7.3fs | %7.3fs\n" "  └─ average" "$ttft_avg" "$total_avg"
  fi
  printf -- "------------------------------------------------------------------\n"
done

printf "\nTip: the first request after idle pays a cold start — ignore run #1 for a warm-path read.\n\n"
