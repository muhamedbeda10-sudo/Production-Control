# 21. Planning — the cutting-plan app inside this one

**Where:** the sidebar's first entry, **Planning** (`/planning/`). Shown to the owner, and to whom the owner ticks **Planning — open the planning app** (Users & Permissions → Planning).

## What it is
The planning app (repo `planning-`: the week's plan uploaded, built, nested, compared and accepted, and the plan library) runs beside Production-Control and is opened **under this app's own address and sign-in**. It has no sign-in and no address of its own: every request under `/planning/` goes through `app/planning/[[...path]]/route.ts`, which checks the session and the Planning key, then passes the request to the planner (`PLANNER_INTERNAL_URL`, default `http://127.0.0.1:8765`).

- The person's session cookie never reaches the planner; it gets `X-Atc-User-Id` / `X-Atc-User` (who asks) and `X-Forwarded-Prefix: /planning`.
- Without a session a page load goes to the sign-in page; without the key: 403.
- When the planner is down: a 502 page that says so.
- `GET /api/auth/forward` gives the same answer for a router's forward-auth (Traefik), should a server route `/planning` to the planner directly.

## Trailing slashes
The planner's pages end in `/` (`/planning/plans/`). Next's own trailing-slash redirect is off (`skipTrailingSlashRedirect`); `proxy.ts` serves this app's own pages at their bare path instead, so `/tracker/` still opens the tracker.

## Running it
- **On one Windows computer (trial):** `start-local.bat` (no Docker, no admin), or `docker-compose.yml` with Docker — DEPLOY.md → "Local run".
- **On a server:** the planner as a second container on the same network, not published; set `PLANNER_INTERNAL_URL=http://<planner>:8765` on this app.
