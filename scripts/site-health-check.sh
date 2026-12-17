#!/usr/bin/env bash
# Quick uptime check for cruuzmanagement.com.
# Exits non-zero and writes failures.txt if anything is wrong.
set -uo pipefail

BASE="${SITE_URL:-https://cruuzmanagement.com}"
HOST="${BASE#https://}"; HOST="${HOST%%/*}"
FAILURES=()

# path|text that must appear on the page
PAGES=(
  "/|Cruuz Management"
  "/privacy|Privacy"
  "/terms|Terms"
  "/showcase/barbershop|Barbershop"
  "/showcase/restaurant|Restaurant"
  "/showcase/auto-detailing|Detailing"
)

fetch() {
  # Two tries so a single network blip doesn't raise an alarm.
  local url="$1" out code
  for attempt in 1 2; do
    out=$(curl -sS -L --max-time 20 -A "cruuz-site-health-check" -w '\n%{http_code} %{time_total}' "$url" 2>&1)
    code=$(tail -n1 <<<"$out" | cut -d' ' -f1)
    [ "$code" = "200" ] && { printf '%s' "$out"; return 0; }
    sleep 5
  done
  printf '%s' "$out"
  return 1
}

for entry in "${PAGES[@]}"; do
  path="${entry%%|*}"; needle="${entry#*|}"
  body=$(fetch "$BASE$path"); status=$?
  meta=$(tail -n1 <<<"$body"); code=${meta%% *}; secs=${meta##* }
  if [ $status -ne 0 ]; then
    FAILURES+=("$path returned HTTP ${code:-no response}")
  elif ! grep -qi -- "$needle" <<<"$body"; then
    FAILURES+=("$path loaded but is missing expected text \"$needle\"")
  elif awk "BEGIN{exit !($secs > 10)}"; then
    FAILURES+=("$path is slow: ${secs}s")
  else
    echo "OK   $path ($code, ${secs}s)"
  fi
done

# Checkout switch (only once the /buy/ redirects are live on this site)
status_json=$(curl -s --max-time 20 -w '\n%{http_code}' "$BASE/buy/_status")
status_code=$(tail -n1 <<<"$status_json"); status_json=$(sed '$d' <<<"$status_json")
if [ "$status_code" = "404" ]; then
  echo "SKIP checkout switch (/buy/_status not deployed yet)"
elif [ "$status_code" != "200" ]; then
  FAILURES+=("Checkout status page /buy/_status returned HTTP $status_code")
else
  active=$(jq -r '.active // empty' <<<"$status_json" 2>/dev/null)
  active_links=$(jq -r --arg p "$active" '.links[$p] // 0' <<<"$status_json" 2>/dev/null)
  if [ -z "$active" ] || [ "${active_links:-0}" -lt 1 ]; then
    FAILURES+=("Checkout switch is set to \"${active:-nothing}\" but it has no checkout links ($status_json)")
  else
    echo "OK   checkout switch (active: $active, $active_links links)"
    headers=$(curl -s -o /dev/null -D - --max-time 20 "$BASE/buy/profit-calculator")
    location=$(grep -i '^location:' <<<"$headers" | tr -d '\r' | cut -d' ' -f2-)
    provider=$(grep -i '^x-checkout-provider:' <<<"$headers" | tr -d '\r' | cut -d' ' -f2-)
    if [ -z "$location" ]; then
      FAILURES+=("/buy/profit-calculator did not redirect to a checkout (provider: $active)")
    else
      checkout_code=$(curl -s -o /dev/null -L --max-time 30 -w '%{http_code}' "$location")
      if [ "$checkout_code" != "200" ]; then
        FAILURES+=("${provider:-$active} checkout page returned HTTP $checkout_code ($location). If ${provider:-$active} is down, flip the \"provider\" key in the cruuz-checkout-switch KV namespace to the backup.")
      else
        echo "OK   /buy/profit-calculator -> ${provider:-$active} checkout loads"
      fi
    fi
  fi
fi

# www should land on the main domain
www=$(curl -s -o /dev/null -L --max-time 20 -w '%{http_code} %{url_effective}' "https://www.$HOST/")
if [[ "$www" != "200 https://$HOST/" ]]; then
  FAILURES+=("www.$HOST does not land on https://$HOST/ (got: $www)")
else
  echo "OK   www redirect"
fi

# SSL certificate should have at least 14 days left
expiry=$(echo | openssl s_client -servername "$HOST" -connect "$HOST:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
if [ -z "$expiry" ]; then
  FAILURES+=("Could not read the SSL certificate")
else
  days=$(( ( $(date -d "$expiry" +%s) - $(date +%s) ) / 86400 ))
  if [ "$days" -lt 14 ]; then
    FAILURES+=("SSL certificate expires in $days days ($expiry)")
  else
    echo "OK   SSL certificate ($days days left)"
  fi
fi

if [ ${#FAILURES[@]} -gt 0 ]; then
  echo; echo "PROBLEMS FOUND:"
  printf -- '- %s\n' "${FAILURES[@]}" | tee failures.txt
  exit 1
fi
echo "All checks passed."
