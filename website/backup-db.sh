#!/bin/bash
set -e
BACKUP_DIR=/opt/nmva/backups
mkdir -p "$BACKUP_DIR"
DATE=$(date +%Y%m%d_%H%M%S)
FILE="$BACKUP_DIR/naagmoney_$DATE.sql.gz"

echo "[$(date)] Starting backup to $FILE..."

# Use the Supabase connection string from the .env file
DB_URL=$(grep '^DATABASE_URL=' /opt/nmva/venom-arena-client/.env | cut -d'=' -f2-)

# Dump + gzip in one pipe (psql client is already installed on the VPS)
PGPASSWORD=$(echo "$DB_URL" | sed -n 's|.*://[^:]*:\([^@]*\)@.*|\1|p') \
  pg_dump "$(echo "$DB_URL" | sed 's|?schema=public||')" | gzip > "$FILE"

# Keep only the last 14 days of backups to save disk space
find "$BACKUP_DIR" -name "naagmoney_*.sql.gz" -mtime +14 -delete

echo "[$(date)] Backup complete. Size: $(du -h "$FILE" | cut -f1)"
