#!/bin/bash
# Nightly backup of the health database: a compressed dump into a staging
# folder (which a separate job copies to the NAS), a check that the dump
# really holds the tables, 14 days of history, and an Uptime Kuma check-in.
#
# Run from cron, e.g.:
#   40 2 * * * /home/you/health-db-backup.sh >> /home/you/health-db-backup.log 2>&1
set -euo pipefail

# ===== Settings =====
STAGING_DIR="/path/to/backup-staging/health-db"
CONTAINER="health-db"
DB_USER="health"
DB_NAME="health"
KEEP_DAYS=14
# Uptime Kuma Push monitor URL, up to the token and nothing after it.
# Set the monitor's heartbeat interval to a bit over a day (e.g. 90000 s).
KUMA_PUSH_URL="http://your-kuma:3001/api/push/YOUR_PUSH_TOKEN"
# ====================

report_status() {
  curl -fsS -m 10 --retry 2 "${KUMA_PUSH_URL}?status=${1}&msg=${2}&ping=" || true
}
trap 'report_status down "backup+failed"' ERR

mkdir -p "$STAGING_DIR"   # after the trap, so a folder problem is reported too
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
DUMP="$STAGING_DIR/health-db-$TIMESTAMP.sql.gz"

echo "[$(date)] Starting health-db backup..."
docker exec "$CONTAINER" pg_dump -U "$DB_USER" "$DB_NAME" | gzip > "$DUMP"

# The dump must contain every table, or it isn't a backup.
for table in food_log bp_readings glucose_readings weight_readings; do
  zcat "$DUMP" | grep -q "CREATE TABLE public.$table " || { echo "Missing table $table in dump"; false; }
done
echo "Dump OK: $(du -h "$DUMP" | cut -f1)"

find "$STAGING_DIR" -maxdepth 1 -type f -name 'health-db-*.sql.gz' -mtime +"$KEEP_DAYS" -delete

echo "[$(date)] health-db backup complete."
report_status up "backup+ok"
