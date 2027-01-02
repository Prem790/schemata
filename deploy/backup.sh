#!/usr/bin/env bash
# Nightly database backup: encrypted, kept here (last 14) and copied to a private S3 bucket.
#
# Encrypted with a public key. The server can lock a backup but not open one: the private key is kept only by you.
# Lose that key and the backups are useless, so keep it in your password manager.
#
# Settings are in ~/.schemata-backup (chmod 600), not in .env.production, so the app never sees them:
#   BACKUP_PUBLIC_KEY=age1...        from: age-keygen
#   BACKUP_BUCKET=...                private S3 bucket
#   BACKUP_REGION=ap-southeast-2
#   BACKUP_AWS_KEY_ID=...            an IAM user that may only add files to this bucket (s3:PutObject)
#   BACKUP_AWS_SECRET=...
#
# Needs: sudo apt install age
# Every night at 21:30 UTC (3:00 in India), from crontab -e:
#   30 21 * * * $HOME/schemata/deploy/backup.sh >> $HOME/backups/backup.log 2>&1
# Try a restore now and then: bash deploy/restore-test.sh
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
fail() { echo "$(date -u +%FT%TZ) FAILED: $*" >&2; exit 1; }

settings=${BACKUP_SETTINGS:-$HOME/.schemata-backup}
[[ -f $settings ]] || fail "missing $settings (see the top of this script)"
[[ "$(stat -c %a "$settings")" == 600 ]] || fail "run: chmod 600 $settings"
setting() { sed -n "s/^$1=//p" "$settings" | tail -1 | tr -d '\r'; }
for name in BACKUP_PUBLIC_KEY BACKUP_BUCKET BACKUP_REGION BACKUP_AWS_KEY_ID BACKUP_AWS_SECRET; do
  [[ -n "$(setting $name)" ]] || fail "$name is empty in $settings"
done
command -v age >/dev/null || fail "age is not installed: sudo apt install age"

dir=$HOME/backups
mkdir -p "$dir"
chmod 700 "$dir"
name=uml_chat-$(date -u +%F-%H%M%S).sql.gz.age
tmp=$(mktemp "$dir/.new.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT

# Never on disk unencrypted. --no-privileges: the migrate step sets the rights again after a restore.
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres pg_dump -U uml --no-privileges uml_chat \
  | gzip | age -r "$(setting BACKUP_PUBLIC_KEY)" > "$tmp" || fail "the database could not be saved"
[[ $(stat -c %s "$tmp") -gt 2000 ]] || fail "the backup is almost empty"
mv -- "$tmp" "$dir/$name"

# The key goes in through a pipe, so it never shows in the list of running programs.
curl --config <(printf 'user = "%s:%s"\n' "$(setting BACKUP_AWS_KEY_ID)" "$(setting BACKUP_AWS_SECRET)") \
  --silent --show-error --fail --retry 3 --max-time 600 \
  --aws-sigv4 "aws:amz:$(setting BACKUP_REGION):s3" --upload-file "$dir/$name" \
  "${BACKUP_S3_URL:-https://$(setting BACKUP_BUCKET).s3.$(setting BACKUP_REGION).amazonaws.com}/$name" >/dev/null \
  || fail "saved on this server, but the copy to S3 failed"

# Names contain the date, so the newest sort last. Old unencrypted backups are left for you to delete.
find "$dir" -maxdepth 1 -name 'uml_chat-*.sql.gz.age' | sort | head -n -14 | xargs -r rm --
touch "$dir/last-success"
echo "$(date -u +%FT%TZ) OK: $name ($(stat -c %s "$dir/$name") bytes), here and in S3"
