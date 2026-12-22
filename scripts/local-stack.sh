#!/usr/bin/env bash
# Docker-free local Supabase: Postgres 17, GoTrue (Supabase Auth), PostgREST,
# Mailpit and a node gateway on the ports `supabase start` would use.
#   local-stack.sh up      install pinned binaries if missing, start everything (idempotent)
#   local-stack.sh down    stop everything (kills each process group)
#   local-stack.sh status  show what is running
#   local-stack.sh reset   down, then delete the database and logs (.tools/run)
# Not run locally: Realtime and Storage servers (see README "Local stack").
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TOOLS="$ROOT/.tools"
RUN="$TOOLS/run"
ENV_FILE="$ROOT/.env.e2e"
# shellcheck source=stack-versions.env
source "$ROOT/scripts/stack-versions.env"

PG_PORT=54322 GATEWAY_PORT=54321 MAIL_HTTP_PORT=54324 MAIL_SMTP_PORT=54325
POSTGREST_PORT=54330 GOTRUE_PORT=54331
POSTGREST_DIR="$TOOLS/postgrest-$POSTGREST_VERSION"
GOTRUE_DIR="$TOOLS/gotrue-$GOTRUE_VERSION"
MAILPIT_DIR="$TOOLS/mailpit-$MAILPIT_VERSION"
SERVICES=(postgres mailpit postgrest gotrue gateway)  # start order; down goes in reverse

# Postgres server binaries: same lookup as scripts/test-db.sh.
if [[ -z "${PG_BIN:-}" ]]; then
  if [[ -x /usr/lib/postgresql/17/bin/initdb ]]; then PG_BIN=/usr/lib/postgresql/17/bin
  else PG_BIN="$TOOLS/pg17/usr/lib/postgresql/17/bin"; fi
fi
export PGOPTIONS="-c client_min_messages=warning"
PSQL="psql -X -q -h 127.0.0.1 -p $PG_PORT -U postgres -d postgres -v ON_ERROR_STOP=1"

log() { echo "[stack] $*"; }
die() { echo "[stack] $*" >&2; exit 1; }

# install NAME URL SHA256 DEST: download once into .tools/dl, verify, extract.
install() {
  local name=$1 url=$2 sha=$3 dest=$4 file
  [[ -d "$dest" ]] && return
  file="$TOOLS/dl/$(basename "$url")"
  mkdir -p "$TOOLS/dl"
  if [[ ! -f "$file" ]]; then log "downloading $name"; curl -fsSL -o "$file.part" "$url"; mv "$file.part" "$file"; fi
  echo "$sha  $file" | sha256sum -c --quiet - || { rm -f "$file"; die "$name: sha256 mismatch, deleted $file"; }
  mkdir -p "$dest.tmp" && tar -xf "$file" -C "$dest.tmp" && mv "$dest.tmp" "$dest"
}

pid_of() { cat "$RUN/$1.pid" 2>/dev/null || true; }
alive() { local pid; pid=$(pid_of "$1"); [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; }

# start NAME CMD...: own session (setsid) so `down` can kill the whole group.
start() {
  local name=$1; shift
  if alive "$name"; then log "$name already running (pid $(pid_of "$name"))"; return; fi
  setsid "$@" >"$RUN/$name.log" 2>&1 </dev/null &
  echo $! >"$RUN/$name.pid"
}

# wait_for NAME CMD...: poll CMD for up to 30s.
wait_for() {
  local name=$1; shift
  for _ in $(seq 150); do
    "$@" >/dev/null 2>&1 && { log "$name up"; return; }
    alive "$name" || break
    sleep 0.2
  done
  tail -n 30 "$RUN/$name.log" >&2 || true
  die "$name did not become ready, log: .tools/run/$name.log"
}

stop() {
  local name=$1 pid
  pid=$(pid_of "$name")
  [[ -n "$pid" ]] || return 0
  if kill -0 "$pid" 2>/dev/null; then
    # Postgres: SIGINT to the postmaster is a fast shutdown; it stops its own children.
    if [[ $name == postgres ]]; then kill -INT "$pid"; else kill -TERM -- "-$pid" 2>/dev/null || true; fi
    for _ in $(seq 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.2; done
    kill -KILL -- "-$pid" 2>/dev/null || true
    log "$name stopped"
  fi
  rm -f "$RUN/$name.pid"
}

gotrue_env() {
  GOTRUE_ENV=(
    GOTRUE_API_HOST=127.0.0.1 PORT=$GOTRUE_PORT GOTRUE_API_PORT=$GOTRUE_PORT
    API_EXTERNAL_URL="http://127.0.0.1:$GATEWAY_PORT/auth/v1"
    GOTRUE_DB_DRIVER=postgres
    GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin@127.0.0.1:$PG_PORT/postgres"
    GOTRUE_DB_MIGRATIONS_PATH="$GOTRUE_DIR/migrations"
    GOTRUE_SITE_URL="$APP_URL" GOTRUE_URI_ALLOW_LIST="$APP_URL/**"
    GOTRUE_DISABLE_SIGNUP=false GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=false
    GOTRUE_PASSWORD_MIN_LENGTH=8
    # Default 10s answers 504 when bcrypt runs slow on a loaded machine or CI runner (seed creates 150 users).
    GOTRUE_API_MAX_REQUEST_DURATION=60s
    GOTRUE_JWT_SECRET="$SUPABASE_JWT_SECRET" GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated
    GOTRUE_JWT_ADMIN_ROLES=service_role GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated
    GOTRUE_SMTP_HOST=127.0.0.1 GOTRUE_SMTP_PORT=$MAIL_SMTP_PORT
    GOTRUE_SMTP_ADMIN_EMAIL=noreply@vouch.local GOTRUE_SMTP_SENDER_NAME=Vouch
    GOTRUE_SMTP_MAX_FREQUENCY=1s GOTRUE_RATE_LIMIT_EMAIL_SENT=1000
    GOTRUE_MAILER_SUBJECTS_CONFIRMATION="Confirm your Vouch account"
    GOTRUE_MAILER_SUBJECTS_RECOVERY="Reset your Vouch password"
    GOTRUE_MAILER_TEMPLATES_CONFIRMATION="http://127.0.0.1:$GATEWAY_PORT/email/confirmation.html"
    GOTRUE_MAILER_TEMPLATES_RECOVERY="http://127.0.0.1:$GATEWAY_PORT/email/recovery.html"
  )
}

up() {
  install PostgREST "$POSTGREST_URL" "$POSTGREST_SHA256" "$POSTGREST_DIR"
  install GoTrue "$GOTRUE_URL" "$GOTRUE_SHA256" "$GOTRUE_DIR"
  install Mailpit "$MAILPIT_URL" "$MAILPIT_SHA256" "$MAILPIT_DIR"
  [[ -x "$PG_BIN/postgres" ]] || die "no Postgres 17 at $PG_BIN; see README 'Database tests' for the apt-get download step"
  mkdir -p "$RUN"
  [[ -f "$ENV_FILE" ]] || node "$ROOT/scripts/stack/gen-env.mjs" "$ENV_FILE"
  set -a; source "$ENV_FILE"; set +a
  gotrue_env

  local fresh=0
  if [[ ! -f "$RUN/pgdata/PG_VERSION" ]]; then
    "$PG_BIN/initdb" -D "$RUN/pgdata" -U postgres --auth=trust -E UTF8 --no-locale >"$RUN/initdb.log" 2>&1 \
      || { cat "$RUN/initdb.log" >&2; die "initdb failed"; }
    fresh=1
  fi
  # TCP on loopback only, trust auth: a local dev database, never reachable from outside.
  start postgres "$PG_BIN/postgres" -D "$RUN/pgdata" -p $PG_PORT -c listen_addresses=127.0.0.1 \
    -c unix_socket_directories= -c wal_level=logical
  wait_for postgres pg_isready -q -h 127.0.0.1 -p $PG_PORT

  if [[ $fresh == 1 || ! -f "$RUN/bootstrapped" ]]; then
    [[ $fresh == 1 ]] || die "database exists but was never fully bootstrapped; run: bash scripts/local-stack.sh reset"
    log "bootstrapping database"
    $PSQL -f "$ROOT/scripts/stack/roles.sql" >/dev/null
    env "${GOTRUE_ENV[@]}" "$GOTRUE_DIR/auth" migrate >"$RUN/gotrue-migrate.log" 2>&1 \
      || { tail -n 30 "$RUN/gotrue-migrate.log" >&2; die "GoTrue migrations failed"; }
    $PSQL -f "$ROOT/scripts/stack/after-auth.sql" >/dev/null
    for f in "$ROOT"/supabase/migrations/*.sql; do $PSQL -f "$f" >/dev/null; done
    touch "$RUN/bootstrapped"
  fi

  start mailpit "$MAILPIT_DIR/mailpit" --listen 127.0.0.1:$MAIL_HTTP_PORT --smtp 127.0.0.1:$MAIL_SMTP_PORT
  wait_for mailpit curl -fsS "http://127.0.0.1:$MAIL_HTTP_PORT/livez"

  start postgrest env \
    PGRST_DB_URI="postgres://authenticator@127.0.0.1:$PG_PORT/postgres" \
    PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$SUPABASE_JWT_SECRET" \
    PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=$POSTGREST_PORT \
    "$POSTGREST_DIR/postgrest"
  wait_for postgrest curl -fsS "http://127.0.0.1:$POSTGREST_PORT/"

  start gotrue env "${GOTRUE_ENV[@]}" "$GOTRUE_DIR/auth" serve
  wait_for gotrue curl -fsS "http://127.0.0.1:$GOTRUE_PORT/health"

  start gateway env ANON_KEY="$NEXT_PUBLIC_SUPABASE_ANON_KEY" SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" \
    GOTRUE_PORT=$GOTRUE_PORT POSTGREST_PORT=$POSTGREST_PORT GATEWAY_PORT=$GATEWAY_PORT \
    TEMPLATES_DIR="$ROOT/supabase/templates" node "$ROOT/scripts/local-gateway.mjs"
  wait_for gateway curl -fsS -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY" "http://127.0.0.1:$GATEWAY_PORT/auth/v1/health"

  log "ready: API http://127.0.0.1:$GATEWAY_PORT, DB postgres://postgres@127.0.0.1:$PG_PORT/postgres, mail http://127.0.0.1:$MAIL_HTTP_PORT, keys in .env.e2e"
}

down() {
  local i
  for ((i = ${#SERVICES[@]} - 1; i >= 0; i--)); do stop "${SERVICES[i]}"; done
}

status() {
  local s rc=0
  for s in "${SERVICES[@]}"; do
    if alive "$s"; then echo "$s: running (pid $(pid_of "$s"))"; else echo "$s: stopped"; rc=1; fi
  done
  return $rc
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  status) status ;;
  reset) down; rm -rf "$RUN"; log "wiped .tools/run" ;;
  *) echo "usage: $0 up|down|status|reset" >&2; exit 2 ;;
esac
