#!/usr/bin/env bash
# Vitest mit echter Wegwerf-DB: legt im Dev-Stack-Postgres (Host-Port aus DATABASE_URL in .env)
# eine frische Datenbank an, führt die Tests dagegen aus und löscht sie wieder.
# Die DB-Tests setzen eine leere DB voraus und räumen nicht vollständig auf; ohne frische DB
# scheitert ein zweiter Lauf an doppelten Tags. Dateien laufen nacheinander, weil sie sich eine DB teilen.
#
#   scripts/test-db.sh [vitest-Argumente]     (z. B. scripts/test-db.sh src/tests/cash-db.test.ts)
set -euo pipefail
cd "$(dirname "$0")/.."

CONTAINER=${TEST_DB_CONTAINER:-on-duty-dev-stack-db-1}
DB=onduty_test_$$
URL=$(grep -m1 '^DATABASE_URL=' .env | cut -d= -f2-)
USER_PW=${URL#*://}
USER_PW=${USER_PW%%@*}
HOSTPORT=${URL#*@}
HOSTPORT=${HOSTPORT%%/*}
PGUSER=${USER_PW%%:*}

docker exec "$CONTAINER" psql -q -U "$PGUSER" -d postgres -c "create database \"$DB\"" >/dev/null
cleanup() { docker exec "$CONTAINER" psql -q -U "$PGUSER" -d postgres -c "drop database if exists \"$DB\" with (force)" >/dev/null; }
trap cleanup EXIT

TEST_DATABASE_URL="postgres://$USER_PW@$HOSTPORT/$DB" pnpm exec vitest run --no-file-parallelism "$@"
