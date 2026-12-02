#!/usr/bin/env bash
# Provenance quickstart for macOS and Linux: checks what usually goes wrong, then starts the stack.
# Run from anywhere:  bash scripts/quickstart.sh
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
  printf '\n  %s\n  Fix: %s\n' "$1" "$2" >&2
  exit 1
}

env_value() {
  sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" .env | head -n 1 | tr -d "\"'\r"
}

started=$(date +%s)
echo "Provenance quickstart"

# 1. Docker is installed and running.
command -v docker > /dev/null ||
  fail "Docker is not installed." "Install Docker (https://docs.docker.com/get-docker/), start it, and run this again."
docker info > /dev/null 2>&1 ||
  fail "Docker is installed but not running." "Start Docker, wait until it is running, and run this again."
echo "  [ok] Docker is running"

# 2. .env exists (copied from .env.example on first run).
if [ ! -f .env ]; then
  cp .env.example .env
  echo "  [ok] Created .env from .env.example"
fi

# 3. The web port is free, unless this stack already holds it.
port=$(env_value WEB_PORT)
port=${port:-3000}
if docker compose port web 3000 2> /dev/null | grep -q ":$port$"; then
  echo "  [ok] Port $port already serves this stack"
elif (exec 3<> "/dev/tcp/127.0.0.1/$port") 2> /dev/null; then
  fail "Port $port is in use by another program." "Close that program, or add WEB_PORT=3001 to .env and run this again."
else
  echo "  [ok] Port $port is free"
fi

# 4. A session secret (48 random characters) for this machine.
if [ -z "$(env_value SESSION_SECRET)" ]; then
  secret=$(head -c 36 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n')
  grep -v '^[[:space:]]*SESSION_SECRET[[:space:]]*=' .env > .env.tmp || true
  printf 'SESSION_SECRET=%s\n' "$secret" >> .env.tmp
  mv .env.tmp .env
  echo "  [ok] Generated SESSION_SECRET in .env"
fi

# 5. The Groq key, if there is one (never printed).
key=$(env_value GROQ_API_KEY)
if [ -z "$key" ]; then
  echo "  [!!] No GROQ_API_KEY: search, upload and sources work; chat answers need a free key"
  echo "       from https://console.groq.com/keys (paste it into .env, then run this again)."
else
  status=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 \
    -H "Authorization: Bearer $key" https://api.groq.com/openai/v1/models || echo 000)
  case "$status" in
    200) echo "  [ok] Groq key works" ;;
    401 | 403) fail "Groq rejected GROQ_API_KEY." "Create a fresh key at https://console.groq.com/keys, paste it into .env, and run this again." ;;
    *) echo "  [!!] Could not reach Groq to check the key; starting anyway." ;;
  esac
fi

# 6. Pull the published images (demo snapshot included); build from source only if that fails.
#    Then start; --wait returns once every service is healthy.
echo "Downloading the images (about 500 MB the first time)..."
if docker compose pull --quiet; then
  echo "Starting the stack..."
  up=(docker compose up -d --wait)
else
  echo "  [!!] Could not download the images; building them from source (several minutes)."
  up=(docker compose up -d --wait --build)
fi
"${up[@]}" ||
  fail "The stack did not become healthy." "Run 'docker compose logs' to see which service failed."
url="http://localhost:$port"
printf '\nReady at %s after %s s. Sign in with "Continue as demo user".\n' "$url" "$(($(date +%s) - started))"
if command -v open > /dev/null; then open "$url"; elif command -v xdg-open > /dev/null; then xdg-open "$url" > /dev/null 2>&1 || true; fi
