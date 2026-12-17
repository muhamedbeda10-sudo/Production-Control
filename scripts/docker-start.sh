#!/bin/sh
# The container's start (Dockerfile): bring the database's schema up to date,
# then the app itself.
set -e
# this build's static files join the earlier builds' on the shared volume
# (Dockerfile), before the app starts — Next lists them once, at start: a page
# open from an earlier build still finds its CSS and JS here. Files older than
# 30 days go, and this build's come straight back.
STATIC=/app/uploads/_next-static
mkdir -p "$STATIC"
find "$STATIC" -type f -mtime +30 -delete 2>/dev/null || true
cp -Rn .next/static-build/. "$STATIC"/
# #1164: 20270115100000_lss_panel failed on the server (a line check, fixed by 20270115095000_panel_lines_check);
# mark it rolled back so it runs again after the fix. Refused (and ignored) when it is not in a failed state.
# Remove once every database has it applied.
npx prisma migrate resolve --rolled-back 20270115100000_lss_panel >/dev/null 2>&1 || true
npx prisma migrate deploy
exec npx next start -H 0.0.0.0 -p "${PORT:-3000}"
