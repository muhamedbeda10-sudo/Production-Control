# Self-hosted on one VPS with Coolify

Since 21 Nov 2026 the app, its PostgreSQL, the planner and n8n run on one Hostinger VPS under Coolify (https://atc.bedaaps.tech). Vercel and Supabase are no longer used; one server holds the factory's data and runs the planner's long Python jobs next to the app. A merge to `master` builds the image on GitHub Actions and Coolify pulls it; the container applies migrations when it starts. Details in `DEPLOY.md`.

## Consequences

- Backups are on the same server until off-site backups are switched on (tracked as an issue).
- A cloud session cannot reach the database; server work goes through the "ATC Server" Remote Control session on the VPS.
