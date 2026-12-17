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
