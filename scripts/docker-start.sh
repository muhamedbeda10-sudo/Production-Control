#!/bin/sh
# The container's start (Dockerfile): bring the database's schema up to date,
# start the automations' clock beside the app, then the app itself.
set -e
npx prisma migrate deploy
node scripts/server-clock.mjs &
exec npx next start -H 0.0.0.0 -p "${PORT:-3000}"
