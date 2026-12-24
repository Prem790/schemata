#!/usr/bin/env bash
# Nightly database backup, keeps the last 14. Install with: crontab -e  →  0 3 * * * $HOME/uml-chat/deploy/backup.sh
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
mkdir -p "$HOME/backups"
dest="$HOME/backups/uml_chat-$(date +%F).sql.gz"
tmp=$(mktemp "$dest.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres pg_dump -U uml uml_chat | gzip > "$tmp"
gzip -t "$tmp"
mv -- "$tmp" "$dest"
ls -1t "$HOME/backups"/uml_chat-*.sql.gz | tail -n +15 | xargs -r rm --
