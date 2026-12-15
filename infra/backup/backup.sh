#!/bin/sh
# One backup run: a compressed database dump and a tarball of the uploaded photos, then old
# files are removed. The backup container runs this once a day (first run: right at start-up).
set -eu
stamp=$(date +%Y%m%d-%H%M%S)
cd /backups
pg_dump --no-owner --format=custom --file="db-$stamp.dump.tmp"
mv "db-$stamp.dump.tmp" "db-$stamp.dump"
tar -czf "uploads-$stamp.tar.gz.tmp" -C /uploads .
mv "uploads-$stamp.tar.gz.tmp" "uploads-$stamp.tar.gz"
find /backups -maxdepth 1 \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' \) -mtime +"${BACKUP_KEEP_DAYS:-14}" -delete
echo "backup $stamp done: $(ls /backups | wc -l) files kept"
