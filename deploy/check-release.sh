#!/usr/bin/env bash
# Read-only checks on the release host. Never starts containers or prints secrets.
set -euo pipefail
cd "$(dirname "$0")/.."
stack=(docker compose -f docker-compose.prod.yml --env-file .env.production)
[[ -f .env.production ]] || { echo 'Missing .env.production'; exit 1; }
"${stack[@]}" config --quiet
for service in app postgres worker caddy plantuml; do
  running=$("${stack[@]}" ps --status running --services "$service")
  [[ "$running" == "$service" ]] || { echo "Not running: $service"; exit 1; }
done
"${stack[@]}" exec -T app node <<'NODE'
const e=process.env;
const missing=["APP_URL","SESSION_SECRET","SENTRY_DSN","SES_REGION","EMAIL_FROM","NEXT_PUBLIC_TURNSTILE_SITE_KEY","TURNSTILE_SECRET_KEY","GITHUB_TOKEN","LLM_PRICES"].filter(k=>!e[k]?.trim());
if (missing.length) throw Error("Missing configuration: "+missing.join(", "));
if(e.APP_URL!=="https://schemata.co.in"||e.SESSION_SECRET.length<32||/^[123]x0{10}/.test(e.TURNSTILE_SECRET_KEY)||/^[123]x0{10}/.test(e.NEXT_PUBLIC_TURNSTILE_SITE_KEY)) throw Error("Check origin, session secret or test Turnstile settings");
fetch(e.APP_URL+"/api/health",{signal:AbortSignal.timeout(15000)}).then(r=>r.json()).then(h=>{
 // "ok" covers PlantUML, the model's key, the database and the session secret. If it fails, the app's log says which.
 if(!h.ok||!h.historyEnabled||e.LLM_PROVIDER==="mock") throw Error("Health check failed");
 console.log("Public health endpoint and runtime configuration OK");
}).catch(err=>{console.error(err.message);process.exitCode=1});
NODE
migration=$("${stack[@]}" exec -T postgres psql -XAt -U uml uml_chat -c "SELECT count(*) FROM schema_migrations WHERE id='015_repository_questions'")
[[ "$migration" == 1 ]] || { echo 'Missing migration 015'; exit 1; }
for service in app worker; do
  "${stack[@]}" exec -T "$service" node -e '
    if (process.getuid() === 0) throw Error("runs as root");
    if (new URL(process.env.DATABASE_URL).username !== "schemata_app" || process.env.POSTGRES_PASSWORD) throw Error("has the main database user");
  ' 2>/dev/null || { echo "$service runs as root or has the main database user"; exit 1; }
done
rights=$("${stack[@]}" exec -T postgres psql -XAt -U uml uml_chat -c "SELECT rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname='schemata_app'")
[[ "$rights" == f ]] || { echo 'The app database user is missing or has too many rights'; exit 1; }
version=$(sed -n 's/^export const ENGINE_VERSION = \([0-9]*\);.*/\1/p' lib/repo/engine.ts)
[[ -n "$version" ]]
logs=$("${stack[@]}" logs --no-color --tail=1000 worker)
grep -Fq "repo_analysis_v$version" <<<"$logs" || { echo "Worker version not confirmed in recent logs"; exit 1; }
# Written by deploy/backup.sh only after the encrypted copy has also reached S3.
[[ -n "$(find "$HOME/backups/last-success" -mmin -2160 2>/dev/null)" ]] || { echo "No backup in the last 36 hours: see $HOME/backups/backup.log"; exit 1; }
echo 'Runtime checks passed. Still verify real login, guest generation, monitoring delivery and a restore.'

