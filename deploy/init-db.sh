#!/bin/sh
# The official entrypoint can source this script. Keep its shell unchanged.
(
    set -eu
    flowdesk_password=$(cat /run/secrets/db_password)
    if [ "${#flowdesk_password}" -lt 16 ]; then
        echo "The Flowdesk database secret must have at least 16 characters." >&2
        exit 1
    fi
    export flowdesk_password
    psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres <<'SQL'
\getenv secret flowdesk_password
CREATE ROLE flowdesk LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'secret';
CREATE DATABASE flowdesk OWNER flowdesk;
REVOKE ALL ON DATABASE flowdesk FROM PUBLIC;
\connect flowdesk
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SQL
)
