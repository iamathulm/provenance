#!/usr/bin/env bash
# End-to-end smoke test of a running Provenance site, as a reviewer would use it:
#   bash scripts/smoke.sh https://provenance.example.vercel.app [--search-only|--require-answer]
# Waits for the API to wake (up to 240 s), signs in as the demo user, searches Company KB and
# streams one answer. Prints timings; exits non-zero on the first failure. Needs curl and node.
# --search-only skips the answer: the scheduled check uses it, so it does not add a conversation
# to the shared demo account every 6 hours (the search alone keeps Qdrant Cloud active).
# --require-answer also fails unless the main answer model wrote an answer: the daily check uses
# it, so a model that was retired or started failing is noticed even though the backup covers it.
set -euo pipefail

base="${1:?usage: smoke.sh BASE_URL [--search-only]}"
mode="${2:-}"
base="${base%/}"
api="$base/api"
origin="Origin: $base"
jar="$(mktemp)"
trap 'rm -f "$jar"' EXIT

json() { node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const v=new Function("x","return "+process.argv[1])(JSON.parse(d));console.log(v ?? "")})' "$1"; }
fail() { echo "smoke: FAILED: $1" >&2; exit 1; }
now() { date +%s%N; }
ms() { echo $(( ($(now) - $1) / 1000000 )); }

start=$(now)
for _ in $(seq 1 80); do
  if curl -fsS --max-time 10 "$api/readyz" 2> /dev/null | grep -q '"ready"'; then ready=1; break; fi
  sleep 3
done
[ "${ready:-}" = 1 ] || fail "API not ready after 240 s"
echo "smoke: ready after $(ms "$start") ms"

curl -fsS -c "$jar" -H "$origin" -H 'content-type: application/json' \
  -X POST "$api/v1/auth/demo-login" -d '{"account":"primary"}' > /dev/null || fail "demo sign-in"
workspace=$(curl -fsS -b "$jar" "$api/v1/workspaces" | json 'x.find(w => w.name === "Company KB")?.id')
[ -n "$workspace" ] || fail "Company KB workspace missing"

start=$(now)
hits=$(curl -fsS -b "$jar" -H "$origin" -H 'content-type: application/json' \
  -X POST "$api/v1/workspaces/$workspace/search" -d '{"query":"battery fault"}' | json 'x.hits.length')
[ "${hits:-0}" -ge 1 ] || fail "search returned no hits"
echo "smoke: search $hits hits in $(ms "$start") ms"

if [ "$mode" = "--search-only" ]; then echo "smoke: OK (search only)"; exit 0; fi

# A unique question, so the answer cache cannot hide a broken stream.
conversation=$(curl -fsS -b "$jar" -H "$origin" -H 'content-type: application/json' \
  -X POST "$api/v1/workspaces/$workspace/conversations" -d '{}' | json 'x.id')
start=$(now)
stream=$(curl -fsSN --max-time 120 -b "$jar" -H "$origin" -H 'content-type: application/json' \
  -X POST "$api/v1/workspaces/$workspace/conversations/$conversation/messages" \
  -d "{\"question\":\"What must a pilot do after an in-flight battery fault? (check $(date -u +%Y%m%dT%H%M%SZ))\"}" \
  -w '\nfirst-byte %{time_starttransfer}\n') || fail "answer stream"
grep -q '^event: final' <<< "$stream" || fail "answer stream ended without a final event"
status=$(grep -A1 '^event: final' <<< "$stream" | sed -n 's/^data: //p' | json 'x.status ?? x.message?.status')
echo "smoke: answer '$status' in $(ms "$start") ms ($(grep -c '^event: token' <<< "$stream") token events, $(grep '^first-byte' <<< "$stream"))"

if [ "$mode" = "--require-answer" ]; then
  [ "$status" = answered ] || fail "expected an answer, got '$status'"
  config="$(dirname "$0")/../apps/api/src/provenance/core/config.py"
  main_model=$(sed -n 's/^ *answer_models: list\[str\] = \["\([^"]*\)".*/\1/p' "$config")
  [ -n "$main_model" ] || fail "no answer model found in $config"
  model=$(grep -A1 '^event: final' <<< "$stream" | sed -n 's/^data: //p' | json 'x.model ?? x.message?.model')
  [ "$model" = "$main_model" ] ||
    fail "answered by '$model', not the main model '$main_model' (its quota was busy, or it is failing)"
  echo "smoke: main model '$model' answered"
fi
echo "smoke: OK"
