# نظام متابعة الإنتاج — Production Control

Production planning and tracking for the plant's three lines: the **transformers (TR)**, the **LV panels (LV)** and the **meter boxes (MB)**, at https://atc.bedaaps.tech.
English UI and data values (`lang="en"`, left to right); Arabic appears only where the assistant answers in it.

Agents: the current state of the system and the rules that hold are in `CLAUDE.md` ("The system now"); where this README disagrees with it, `CLAUDE.md` is right.

## Stack
Next.js 16 (App Router) · TypeScript · Tailwind v4 · Prisma + PostgreSQL (on the Hostinger VPS in production) · ExcelJS · Recharts · Vitest; the planner (`planner/`) is Python.
The numbers come from one engine, `lib/tracking/engine/` (typed app code under the number lock, ADR 0003; how it is built: `docs/engine.md`).

## Setup
Development only (the factory runs on the server, there is no local run):
```bash
npm install
# .env: DATABASE_URL and DIRECT_URL of a PostgreSQL database of your own (never the factory's)
npx prisma migrate deploy       # create the tables
node scripts/create-owner.mjs you@example.com "Your name"   # the owner's account (prints a password once)
npm run dev                     # http://localhost:3000
npm run test:run                # unit tests
```
There is no seed script.
On its first start against an empty database the app takes the tracking data by itself: the planning sheet's last state, shipped as `data/tracking/sheet-final-2026-12-09.json.gz` (plans, the production log, attendance and MTR up to 09-12), is written once into `TrackRow` / `TrackMeta` (`seedFromSheetFinal` in `lib/server/tracking.ts`), only when the database holds no tracking row and no recording at all; the file is not in the server's image, so the server never re-seeds.
Everything recorded after that (Record papers, typed attendance, plan orders) is the app's own.
`npm run db:reset` refuses unless the database is on this computer (localhost) and NODE_ENV is not production (`scripts/local-db-only.mjs`; `I_KNOW_THIS_WIPES_THE_DATABASE=1` overrides).
Production runs on a **Hostinger VPS** (KVM 2, Ubuntu 24.04) under **Coolify**, app and PostgreSQL together, at https://atc.bedaaps.tech; a merge to `master` builds the image on GitHub, Coolify pulls it and the container applies the new migrations when it starts (see [DEPLOY.md](DEPLOY.md)). Vercel and Supabase are no longer used.

## Domain
Every feature applies to all three lines, on every screen it touches, unless the line has nothing it applies to.

### Transformers (TR)
- Each transformer has up to **6 components**: CF (Core Frame), TC (Top Cover), TN (Tank), CB (Cable Box) on every order, and AR (Arrester Bracket) and MB (Mono Box) only where the order's KVA / rating call for them (`ITEMS`, `itemApplies` in `lib/domain/constants.ts`).
- Each component passes **Cut (Fabrication) → Welding → Shot Blast → Painting → Delivered**.
  The core frame is never painted: Shot Blast is its finish, and it is delivered from there.
- Recorded from the papers (Record papers on the Plan Tracker); the Plan Tracker only reads.

### LV panels and meter boxes (LV)
- A panel (USS, LSS) is one piece (`PNL`) that passes **Punching → Bending → Painting**, then is delivered (`lib/domain/lv.ts`).
- A meter box (the MB plan) is made of parts; its Box assy and Bottom cover assy are **pressed** after the punch, before bending (`lib/domain/meterBox.ts`).
- The app records no LV welding stage; where the sheet's plans carry a Weld cell, the LV Plan Tracker shows it read only, as the plan counts it.
- Recorded from the papers (Record papers); the LV Plan Tracker only reads.

## Navigation
See [docs/navigation.md](docs/navigation.md).

## Features
One file per feature in `docs/features/` — edit the feature's own file, one sentence per line.

1. [Plan import — the weekly plan](docs/features/01-plan-import.md)
3. [Plan Tracker](docs/features/03-plan-tracker.md)
6. [Material (removed 11-12)](docs/features/06-material.md)
7. [Closing](docs/features/07-close-out-log.md)
8. [Shift log](docs/features/08-shift-log.md)
12. [AI assistant (removed; Claude through the API)](docs/features/12-ai-assistant.md)
15. [Audit log](docs/features/15-audit-log.md)
20. [Plant setup — places, work centres, machines and the shift hours](docs/features/20-plant-setup.md)
21. [Planning — the cutting-plan app inside this one, one sign-in; the Machine plan; what the planner reads here](docs/features/21-planning.md)
22. [Capacity — what each stage can make, the bottleneck, orders loaded before promising](docs/features/22-capacity.md)
23. [MTR sync — the MTR sheet into the app every hour, called by n8n](docs/features/23-mtr-sync.md)

Removed: the Daily log, the daily worklists and the 3D Floor (Dec 2026), the material dashboard, the what-ifs, consumables, the Planning & Production dashboard and the weekly plan by e-mail (Nov 2026).

## Layout
See [docs/layout.md](docs/layout.md).
