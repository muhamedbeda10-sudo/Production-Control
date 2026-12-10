# نظام متابعة الإنتاج — Production Control

Production planning and tracking for the plant's two lines: the **transformers (TR)** and the **LV panels and meter boxes (LV)**, at https://atc.bedaaps.tech.
A Next.js replacement for the `Production_Master_Excel.xlsm` VBA system.
English UI and data values (`lang="en"`, left to right); Arabic appears only where the assistant answers in it.
The attached VBA modules (`modShared`/`modUtil`, `modBoms`, `modCut`, `modWeld`, `modTracker`, `modReport`, `ImportWeek`) are the source of truth; their logic is ported into pure, unit-tested TypeScript in `lib/domain/` and validated against the workbook.

## Stack
Next.js 16 (App Router) · TypeScript · Tailwind v4 · Prisma + PostgreSQL (on the Hostinger VPS in production) · SheetJS · Recharts · Vitest.

## Setup
```bash
npm install
# .env: DATABASE_URL and DIRECT_URL of a PostgreSQL database of your own (never the factory's)
npx prisma migrate deploy       # create the tables
npm run seed -- "C:\path\to\Production_Master_Excel.xlsm"   # import plan 27 + handover log + settings
npm run dev                     # http://localhost:3000
npm run test:run                # unit tests
```
`npm run seed` defaults to the workbook on the Desktop; pass a path to override.
Seeding is idempotent: it wipes and reloads every table, so it is for a development database only.
Production runs on a **Hostinger VPS** (KVM 2, Ubuntu 24.04) under **Coolify**, app and PostgreSQL together, at https://atc.bedaaps.tech; a merge to `master` builds the image on GitHub, Coolify pulls it and the container applies the new migrations when it starts (see [DEPLOY.md](DEPLOY.md)). Vercel and Supabase are no longer used.

## Domain
Every feature applies to both lines, on every screen it touches, unless the line has nothing it applies to.

### Transformers (TR)
- Each transformer has up to **6 components**: CF (Core Frame), TC (Top Cover), TN (Tank), CB (Cable Box) on every order, and AR (Arrester Bracket) and MB (Mono Box) only where the order's KVA / rating call for them (`ITEMS`, `itemApplies` in `lib/domain/constants.ts`).
- Each component passes **Cut (Fabrication) → Welding → Shot Blast → Painting → Delivered**.
  The core frame is never painted: Shot Blast is its finish, and it is delivered from there.
- Chain: delivered ≤ painted ≤ shot blasted ≤ welded ≤ cut ≤ order (the core: delivered ≤ shot blasted ≤ welded).
- A complete transformer (a set) = the least of the components the order needs through a stage.
- Every stage is recorded on its own Floor page (Floor → Fabrication, Welding, Shot Blast, Painting, Delivered); the Plan Tracker only reads.

### LV panels and meter boxes (LV)
- A panel (USS, LSS) is one piece (`PNL`) that passes **Punching → Bending → Painting**, then is delivered (`lib/domain/lv.ts`).
- A meter box (the MB plan) is made of parts; its Box assy and Bottom cover assy are **pressed** after the punch, before bending (`lib/domain/meterBox.ts`).
- Chain: delivered ≤ painted ≤ bent ≤ (pressed ≤) punched ≤ order.
- The panels are no longer welded: that stage left the app (migration `20261118120000_drop_lv_welding`); only the names of old records (a retired worker section, old access keys read as nothing) remain.
- Every stage is recorded on its own Floor page (Floor → LV Punching, LV Bending, LV Painting); the LV Plan Tracker only reads and has no Delivered column (an admin corrects the panels' Delivered rows on the Daily log).

## Navigation
See [docs/navigation.md](docs/navigation.md).

## Features
One file per feature in `docs/features/` — edit the feature's own file, one sentence per line.

1. [Plan import — read by the AI](docs/features/01-plan-import.md)
2. [Daily log](docs/features/02-daily-log.md)
3. [Plan Tracker](docs/features/03-plan-tracker.md)
4. [Daily worklists](docs/features/04-daily-worklists.md)
5. ~~Material dashboard~~ — removed (21 Nov 2026)
6. [Material](docs/features/06-material.md)
7. [Closing](docs/features/07-close-out-log.md)
8. [Shift log](docs/features/08-shift-log.md)
10. ~~What-ifs — through the assistant only~~ — removed with the standard times (21 Nov 2026)
11. ~~Consumables~~ — removed (24 Nov 2026)
12. [AI assistant](docs/features/12-ai-assistant.md)
13. ~~The Planning & Production dashboard~~ — removed with the standard times (21 Nov 2026)
15. [Audit log](docs/features/15-audit-log.md)
18. [3D Floor](docs/features/18-3d-floor.md)
19. ~~Weekly plan by e-mail~~ — removed with the assistant's write tools (21 Nov 2026)
20. [Plant setup — places, work centres, machines and their crews](docs/features/20-plant-setup.md)
21. [Planning — the cutting-plan app inside this one, one sign-in; the Machine plan; what the planner reads here](docs/features/21-planning.md)
22. [Capacity — what each stage can make, the bottleneck, orders loaded before promising](docs/features/22-capacity.md)
23. [MTR sync — the MTR sheet into the app every hour, called by n8n](docs/features/23-mtr-sync.md)

## Validation against the workbook
The pure logic is checked cell-for-cell against the workbook's own computed sheets:
- **Plan Tracker**: **35/39 rows match exactly**.
  The remaining 4 are **stale cached values in the workbook** — e.g. `14002E13M13` shows nonzero on the Plan Tracker sheet but has **zero** handover rows in the log (the sheet is a snapshot from an earlier handover state).
  Our compute produces the correct fresh values.
  See `scripts/validate-tracker.mjs`.

## Key nuances faithfully replicated
- **`BomGroup` merges** same base + same M-number (`12011E13M12`/`E14`/`E16` → `12011|M12`) and is used by the **worklists and reallocation** — but **NOT by the Plan Tracker**, which groups by RAW BOM.
  So those three codes are ONE row in a worklist and THREE rows in the tracker, exactly like the VBA.
  (`lib/domain/bom.ts`, `tracker.ts`)
- **Excel serial dates** convert correctly (46211 = 08/07/2026).
- **`ParseBalance`** splits digit↔letter in **both** directions (the spec's fix over the VBA).

## Notes / deviations
- **Reallocation** is an explicit approve/reject transaction layer rather than silent log mutation.

## Layout
See [docs/layout.md](docs/layout.md).
