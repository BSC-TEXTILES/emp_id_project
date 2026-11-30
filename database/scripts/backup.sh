#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# BSC HRMS backup: MySQL dump + uploaded files archive
# Usage: bash scripts/backup.sh
# Requires: mysqldump on PATH (or MYSQLDUMP env var)
# ---------------------------------------------------------------------------
set -euo pipefail

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

: "${DATABASE_URL:?DATABASE_URL is not set}"

MYSQLDUMP="${MYSQLDUMP:-mysqldump}"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
mkdir -p "$BACKUP_DIR"

# Parse mysql://user:pass@host:port/db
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

DUMP_FILE="$BACKUP_DIR/bsc_hrms-$STAMP.sql"
echo "Backing up database $DB_NAME to $DUMP_FILE"
MYSQL_PWD="$DB_PASS" "$MYSQLDUMP" \
  --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
  --single-transaction --quick --routines --triggers --set-gtid-purged=OFF \
  "$DB_NAME" > "$DUMP_FILE"

if [ -d "${STORAGE_ROOT:-./storage}" ]; then
  ARCHIVE="$BACKUP_DIR/bsc_storage-$STAMP.tar.gz"
  echo "Archiving uploaded files to $ARCHIVE"
  tar -czf "$ARCHIVE" -C "${STORAGE_ROOT:-./storage}" .
fi

find "$BACKUP_DIR" -type f -mtime +"$RETENTION_DAYS" -delete
echo "Backup complete."
