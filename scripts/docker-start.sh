#!/bin/sh
# The container's start (Dockerfile): bring the database's schema up to date,
# start the app's clock beside the app, then the app itself.
set -e
# this build's static files join the earlier builds' on the shared volume
# (Dockerfile), before the app starts — Next lists them once, at start: a page
# open from an earlier build still finds its CSS and JS here. Files older than
# 30 days go, and this build's come straight back.
STATIC=/app/uploads/_next-static
mkdir -p "$STATIC"
find "$STATIC" -type f -mtime +30 -delete 2>/dev/null || true
cp -Rn .next/static-build/. "$STATIC"/
npx prisma migrate deploy
node scripts/server-clock.mjs &
exec npx next start -H 0.0.0.0 -p "${PORT:-3000}"
