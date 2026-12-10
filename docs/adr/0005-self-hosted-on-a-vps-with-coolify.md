# Self-hosted on one VPS with Coolify

Since 21 Nov 2026 the app, its PostgreSQL, the planner and n8n run on one Hostinger VPS under Coolify; Vercel and Supabase are no longer used. One server holds the factory's data and runs the planner's long Python jobs next to the app. The cost: backups and every service share one machine (off-site backups: issue #212). How it is deployed and run: `DEPLOY.md`.

_No rule test: a process or hosting decision, nothing in the code computes it._
