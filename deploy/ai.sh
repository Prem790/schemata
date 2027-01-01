#!/usr/bin/env bash
# Emergency stop for every AI call: new designs, repository maps and Ask answers.
#
#   bash deploy/ai.sh off      stop now (about 10 seconds; what is running is cut off)
#   bash deploy/ai.sh on       start again
#   bash deploy/ai.sh status   is it on or off?
#
# Run it on the server, in the project folder. The site stays up: sign-in, saved designs, maps and downloads all work,
# and visitors read that new work is paused. Maps already asked for wait in the queue until AI is on again.
#
# If this script can't run, switch the key off at the AI provider instead: it stops everything at once.
set -euo pipefail
cd "$(dirname "$0")/.."
file=.env.production
stack=(docker compose -f docker-compose.prod.yml --env-file "$file")
[[ -f $file ]] || { echo "Missing $file: run this on the server, in the project folder."; exit 1; }

status() {
  for service in app worker; do
    value=$("${stack[@]}" exec -T "$service" printenv AI_OFF 2>/dev/null || true)
    [[ "$value" =~ ^(1|true|yes|on)$ ]] && echo "$service: AI is OFF" || echo "$service: AI is on"
  done
}

case "${1:-status}" in
  off) value=1 ;;
  on) value= ;;
  status) status; exit 0 ;;
  *) echo "Use: bash deploy/ai.sh off | on | status"; exit 1 ;;
esac

# Change only the AI_OFF line (or add it); every other line stays as it is. The file keeps its owner and permissions.
if grep -q '^AI_OFF=' "$file"; then
  sed -i "s/^AI_OFF=.*/AI_OFF=$value/" "$file"
else
  [[ -z "$(tail -c1 "$file")" ]] || echo >> "$file"
  echo "AI_OFF=$value" >> "$file"
fi
# Restarts these two containers with the image already on the server. Nothing is downloaded or built.
"${stack[@]}" up -d --no-deps --pull never --force-recreate app worker
status
