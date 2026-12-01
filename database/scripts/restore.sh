#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# BSC HRMS restore
# Usage: bash scripts/restore.sh backups/bsc_hrms-YYYYmmdd-HHMMSS.sql [files.tar.gz]
# WARNING: this replaces the current database contents.
# ---------------------------------------------------------------------------
set -euo pipefail

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

DUMP_FILE="${1:-}"
FILES_ARCHIVE="${2:-}"
if [ -z "$DUMP_FILE" ]; then
  echo "Usage: bash scripts/restore.sh <dump.sql> [storage.tar.gz]" >&2
  exit 1
fi
[ -f "$DUMP_FILE" ] || { echo "Dump file not found: $DUMP_FILE" >&2; exit 1; }
: "${DATABASE_URL:?DATABASE_URL is not set}"

MYSQL="${MYSQL:-mysql}"
PROTO_REMOVED="${DATABASE_URL#mysql://}"
CREDS="${PROTO_REMOVED%%@*}"
HOSTPART="${PROTO_REMOVED#*@}"
DB_USER="${CREDS%%:*}"
DB_PASS="${CREDS#*:}"
DB_HOSTPORT="${HOSTPART%%/*}"
DB_NAME="${HOSTPART#*/}"
DB_HOST="${DB_HOSTPORT%%:*}"
DB_PORT="${DB_HOSTPORT##*:}"
[ "$DB_PORT" = "$DB_HOST" ] && DB_PORT=3306

read -r -p "This will overwrite database '$DB_NAME'. Type RESTORE to continue: " CONFIRM
[ "$CONFIRM" = "RESTORE" ] || { echo "Aborted."; exit 1; }

echo "Restoring $DUMP_FILE"
MYSQL_PWD="$DB_PASS" "$MYSQL" \
  --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
  "$DB_NAME" < "$DUMP_FILE"

if [ -n "$FILES_ARCHIVE" ] && [ -f "$FILES_ARCHIVE" ]; then
  echo "Restoring uploaded files"
  mkdir -p "${STORAGE_ROOT:-./storage}"
  tar -xzf "$FILES_ARCHIVE" -C "${STORAGE_ROOT:-./storage}"
fi

echo "Restore complete. Run 'npm run db:migrate' if migrations need to be applied."
