#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

ENV_FILE="$ROOT_DIR/.env.local"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "Error: .env.local not found at $ENV_FILE. Create it from .env.example before deploying." >&2
  exit 1
fi

if command -v vercel >/dev/null 2>&1; then
  VERCEL_CMD=(vercel)
else
  VERCEL_CMD=(pnpm dlx vercel)
fi

echo "==> Checking Vercel CLI authentication..."
if ! "${VERCEL_CMD[@]}" whoami >/dev/null 2>&1; then
  echo "You are not logged in to Vercel CLI. Run 'vercel login' (or 'pnpm dlx vercel login') and re-run." >&2
  exit 1
fi

if [[ ! -f "$ROOT_DIR/.vercel/project.json" ]]; then
  echo "==> Linking local workspace to Vercel project..."
  "${VERCEL_CMD[@]}" link --yes
fi

strip_quotes() {
  local val="$1"
  if [[ "$val" =~ ^\"(.*)\"$ ]]; then
    printf '%s' "${BASH_REMATCH[1]}"
  elif [[ "$val" =~ ^\'(.*)\'$ ]]; then
    printf '%s' "${BASH_REMATCH[1]}"
  else
    printf '%s' "$val"
  fi
}

push_env_var() {
  local key="$1"
  local value="$2"
  for target in production preview; do
    "${VERCEL_CMD[@]}" env rm "$key" "$target" --yes >/dev/null 2>&1 || true
    printf '%s' "$value" | "${VERCEL_CMD[@]}" env add "$key" "$target" >/dev/null
  done
}

APP_BASE_URL_VALUE=""
echo "==> Syncing environment variables from .env.local to Vercel (production & preview)..."
while IFS= read -r raw_line || [[ -n "$raw_line" ]]; do
  line="${raw_line%$'\r'}"
  # Skip whitespace-only and comment lines
  [[ -z "${line//[[:space:]]/}" ]] && continue
  [[ "$line" =~ ^[[:space:]]*# ]] && continue

  line="${line#export }"
  [[ "$line" != *"="* ]] && continue

  key="${line%%=*}"
  key="$(printf '%s' "$key" | xargs)"
  [[ -z "$key" ]] && continue

  val_raw="${line#*=}"
  val="$(strip_quotes "$val_raw")"

  if [[ "$key" == "APP_BASE_URL" ]]; then
    APP_BASE_URL_VALUE="$val"
  fi

  # Skip empty optional placeholders cleanly without printing values
  if [[ -z "$val" ]]; then
    echo "    [skip empty] $key"
    continue
  fi

  echo "    [sync] $key -> production, preview"
  push_env_var "$key" "$val"
done < "$ENV_FILE"

echo "==> Deploying to Vercel Production..."
DEPLOY_OUTPUT="$("${VERCEL_CMD[@]}" deploy --prod --yes)"
printf '%s\n' "$DEPLOY_OUTPUT"

PROD_URL="$(printf '%s\n' "$DEPLOY_OUTPUT" | grep -Eo 'https://[^[:space:]]+' | grep -v '/inspect/' | tail -n 1 || true)"
if [[ -z "$PROD_URL" ]]; then
  echo "Warning: Could not parse production URL from Vercel output." >&2
  exit 0
fi

PROD_URL="${PROD_URL%/}"
echo "==> Live Production URL: $PROD_URL"

if [[ -z "$APP_BASE_URL_VALUE" || "$APP_BASE_URL_VALUE" == "http://localhost:3000" ]]; then
  echo "==> Updating APP_BASE_URL from localhost/empty to $PROD_URL..."
  push_env_var "APP_BASE_URL" "$PROD_URL"

  if grep -q '^APP_BASE_URL=' "$ENV_FILE"; then
    TMP_ENV="$(mktemp)"
    awk -v url="$PROD_URL" '
      BEGIN { replaced = 0 }
      /^APP_BASE_URL=/ && !replaced { print "APP_BASE_URL=" url; replaced = 1; next }
      { print }
    ' "$ENV_FILE" > "$TMP_ENV"
    mv "$TMP_ENV" "$ENV_FILE"
  else
    printf '\nAPP_BASE_URL=%s\n' "$PROD_URL" >> "$ENV_FILE"
  fi

  echo "==> Re-deploying to Vercel Production so APP_BASE_URL=$PROD_URL takes effect..."
  REDEPLOY_OUTPUT="$("${VERCEL_CMD[@]}" deploy --prod --yes)"
  printf '%s\n' "$REDEPLOY_OUTPUT"

  echo ""
  echo "======================================================================"
  echo " Production deploy complete: $PROD_URL"
  echo " IMPORTANT: Run 'pnpm ens:bootstrap' to sync ENSIP-26 agent-endpoint"
  echo " records on Ethereum Sepolia to $PROD_URL"
  echo "======================================================================"
else
  echo ""
  echo "======================================================================"
  echo " Production deploy complete: $PROD_URL"
  echo " (APP_BASE_URL already set to $APP_BASE_URL_VALUE)"
  echo "======================================================================"
fi
