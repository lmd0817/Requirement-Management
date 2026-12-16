#!/bin/sh
# Restores trusted Flowdesk archives only. Never overwrites or drops a database.
set -eu
umask 077
cd /backups
archive=${1:-}
target=${2:-}
if [ "$#" -ne 2 ] || ! printf '%s' "$archive" | grep -Eq '^flowdesk-[A-Za-z0-9_-]+\.dump$' ||
    ! printf '%s' "$target" | grep -Eq '^flowdesk_restore_[a-z0-9_]{1,46}$'; then
    echo 'Usage: sh restore.sh flowdesk-ARCHIVE.dump flowdesk_restore_NEWNAME' >&2
    exit 1
fi
case "$archive$target" in *[!A-Za-z0-9_.-]*) echo 'Invalid argument' >&2; exit 1 ;; esac
if [ "$target" = "${FLOWDESK_DB_NAME:-flowdesk}" ]; then
    echo 'Refusing to target the active database' >&2
    exit 1
fi
test -f "$archive" && test ! -L "$archive" &&
test -f "$archive.sha256" && test ! -L "$archive.sha256" &&
test "$(sha256sum "$archive")" = "$(cat "$archive.sha256")" || {
    echo 'Archive missing or SHA-256 mismatch' >&2
    exit 1
}
pg_restore --list "$archive" >/dev/null
# createdb must succeed, including when two operators choose the same name.
createdb -U postgres --template=template0 --owner=flowdesk "$target"
psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 \
    -c "REVOKE ALL ON DATABASE \"$target\" FROM PUBLIC"
pg_restore -U flowdesk --no-owner --no-acl --single-transaction --exit-on-error \
    --dbname="$target" "$archive"
psql -X -U flowdesk -d "$target" --single-transaction -v ON_ERROR_STOP=1 -f - <<'SQL'
DELETE FROM sessions;
UPDATE settings SET value='false' WHERE key='webhook_enabled';
UPDATE settings SET value='' WHERE key='webhook_url';
SELECT (SELECT count(*) FROM users) AS users,
       (SELECT count(*) FROM requests) AS requests,
       (SELECT count(*) FROM baselines) AS baselines,
       count(*) AS files, coalesce(sum(octet_length(data)), 0) AS bytes
FROM files;
SQL
echo "Restored into $target only. Verify content before cutover."
