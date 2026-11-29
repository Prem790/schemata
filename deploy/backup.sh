#!/bin/sh
# Nightly database backup, keeps the last 14. Install with: crontab -e  →  0 3 * * * $HOME/uml-chat/deploy/backup.sh
set -e
cd "$(dirname "$0")/.."
mkdir -p "$HOME/backups"
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres pg_dump -U uml uml_chat | gzip > "$HOME/backups/uml_chat-$(date +%F).sql.gz"
ls -1t "$HOME/backups"/uml_chat-*.sql.gz | tail -n +15 | xargs -r rm --
