#!/usr/bin/env bash
# Proves that a backup can be restored. It restores into a throwaway database that has no network and is deleted at the
# end. The live database is never touched.
#
#   bash deploy/restore-test.sh                 the newest backup on this server
#   bash deploy/restore-test.sh <file.age>      another one, for example downloaded from S3
#
# It asks for your private key (the line that starts with AGE-SECRET-KEY-1) and never saves it.
#
# A real restore, on a new server, with the repo and .env.production in place:
#   stack="docker compose -f docker-compose.prod.yml --env-file .env.production"
#   $stack up -d postgres
#   age -d -i key.txt <file.age> | gunzip | $stack exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U uml uml_chat
#   $stack up -d          (then delete key.txt)
set -euo pipefail
cd "$(dirname "$0")/.."
file=${1:-$(find "$HOME/backups" -maxdepth 1 -name 'uml_chat-*.sql.gz.age' | sort | tail -1)}
[[ -n $file && -f $file ]] || { echo "No backup found. Run deploy/backup.sh first."; exit 1; }
image=$(sed -n 's/^ *image: \(postgres:.*\)$/\1/p' docker-compose.prod.yml)
echo "Testing $(basename "$file")"
read -rsp "Private key (it stays hidden): " key; echo
[[ $key == AGE-SECRET-KEY-1* ]] || { echo "That is not the private key: it starts with AGE-SECRET-KEY-1"; exit 1; }

box=schemata-restore-test-$$
trap 'docker rm -f "$box" >/dev/null 2>&1 || true' EXIT
# Trust is safe here: no network, and nobody else can reach it.
docker run -d --name "$box" --network none --memory 256m -e POSTGRES_USER=uml -e POSTGRES_DB=uml_chat -e POSTGRES_HOST_AUTH_METHOD=trust "$image" >/dev/null
# -h 127.0.0.1: Postgres answers there only once its first setup is finished.
for _ in $(seq 60); do docker exec "$box" pg_isready -q -h 127.0.0.1 -U uml -d uml_chat && break; sleep 1; done
age -d -i <(printf '%s\n' "$key") "$file" | gunzip | docker exec -i "$box" psql -X -q -v ON_ERROR_STOP=1 -U uml uml_chat >/dev/null
unset key
count() { docker exec "$box" psql -XAt -U uml uml_chat -c "SELECT count(*) FROM $1"; }
echo "Restored: $(count users) users, $(count conversations) designs, $(count versions) versions, $(count repo_analyses) map analyses, $(count schema_migrations) table updates."
echo "RESTORE WORKS"
