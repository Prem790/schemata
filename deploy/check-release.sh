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
version=$(sed -n 's/^export const ENGINE_VERSION = \([0-9]*\);.*/\1/p' lib/repo/engine.ts)
[[ -n "$version" ]]
logs=$("${stack[@]}" logs --no-color --tail=1000 worker)
grep -Fq "repo_analysis_v$version" <<<"$logs" || { echo "Worker version not confirmed in recent logs"; exit 1; }
backup=$(find "$HOME/backups" -name 'uml_chat-*.sql.gz' -type f -mmin -2160 -print | sort | tail -1)
[[ -n "$backup" ]] || { echo "No recent backup"; exit 1; }
gzip -t "$backup"
echo 'Runtime checks passed. Still verify real login, guest generation, monitoring delivery and a restore.'

