# Notes for Claude

## Hosting (since 21 Nov 2026)
- Production runs on a **Hostinger VPS** (KVM 2, Ubuntu 24.04, `srv2184387.hstgr.cloud`) under **Coolify**: the app, its PostgreSQL and n8n on the one server, at https://atc.bedaaps.tech (Coolify panel: panel.bedaaps.tech).
- **Vercel and Supabase are no longer used.** Do not look for the app, its logs or its database there; an old Vercel deployment only redirects to atc.bedaaps.tech (`proxy.ts`).
- Deploy: a merge to `master` builds the image on GitHub Actions (`.github/workflows/deploy.yml`), Coolify pulls it from the `deploy` branch, and the container applies the migrations when it starts. Details in `DEPLOY.md`.
- On the server: uploads live in `/app/uploads` (a persistent volume), the automations' clock is `scripts/server-clock.mjs` (`AUTOMATIONS_TICK_SECRET`), and `TRUST_PROXY=1` sits behind Traefik.
- The Hostinger connector reaches the VPS (`vps_*` operations); runtime logs are in Coolify.

## AI calls
- Claude Opus 5.5 (`claude-opus-5-5`) rejects a forced `tool_choice` (`tool` / `any`) with a 400: get JSON back through `output_config.format` instead (see `app/api/ai/read-output/route.ts`).
