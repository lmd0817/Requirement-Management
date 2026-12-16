#!/bin/sh
# Run inside the db container. Writes the archive name alone to stdout.
set -eu
umask 077
cd /backups
database=${FLOWDESK_DB_NAME:-flowdesk}
case "$database" in
    *[!a-z0-9_]*|'') echo 'Invalid database name' >&2; exit 1 ;;
esac
work=$(mktemp -d .backup.XXXXXX)
name="flowdesk-$(date -u +%Y%m%dT%H%M%SZ)-${work##*.}.dump"
trap 'rm -f "$work/$name" "$work/$name.sha256"; rmdir "$work"' EXIT
trap 'exit 1' INT TERM HUP
# Refuse to advertise a freshly created, uninitialized database as a backup.
psql -X -U flowdesk -d "$database" -v ON_ERROR_STOP=1 \
    -c 'SELECT 1 FROM users, accounts, requests, files, baselines LIMIT 0' >/dev/null
pg_dump -U flowdesk -d "$database" --format=custom --no-acl --file="$work/$name"
pg_restore --list "$work/$name" >/dev/null
(cd "$work" && sha256sum "$name" > "$name.sha256")
test ! -e "$name" && test ! -e "$name.sha256" || exit 1
mv "$work/$name" .
mv "$work/$name.sha256" .
echo "$name"
