#!/usr/bin/env bash
# Führt Migrationen + RLS-Tests auf einem frischen, temporären Postgres aus.
# Voraussetzung: PostgreSQL-Programme (initdb, pg_ctl, psql) im PATH oder unter /usr/lib/postgresql/*/bin.
# SPDX-License-Identifier: AGPL-3.0-or-later
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
[ -n "$BIN" ] && export PATH="$BIN:$PATH"

DIR="$(mktemp -d)"
PORT="${PGTESTPORT:-54329}"
# Postgres läuft nicht als root: bei Bedarf als Benutzer "postgres" starten.
if [ "$(id -u)" = 0 ]; then
  chown postgres "$DIR"
  run() { su postgres -s /bin/bash -c "export PATH='$PATH'; $1"; }
else
  run() { bash -c "$1"; }
fi

cleanup() { run "pg_ctl -D '$DIR/data' -m immediate stop >/dev/null 2>&1" || true; rm -rf "$DIR"; }
trap cleanup EXIT

run "initdb -D '$DIR/data' -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null"
run "pg_ctl -D '$DIR/data' -o '-p $PORT -k $DIR' -l '$DIR/log' -w start >/dev/null"

P=(psql -h "$DIR" -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q)
"${P[@]}" -c 'create database klassentalk' >/dev/null
P+=(-d klassentalk)

"${P[@]}" -f "$HERE/stub_supabase.sql"
for f in "$HERE"/../migrations/*.sql; do
  echo "→ $(basename "$f")"
  "${P[@]}" -f "$f"
done
"${P[@]}" -f "$HERE/rls_test.sql" 2>&1 | grep -v '^NOTICE:  ok' | sed 's/^psql:[^ ]* //'
