# ATC Planner (TX steel cutting planning)

The web app that builds the weekly cutting plan for the transformer (TX) steel fabrication from the library and
the rules. It runs on the server only (Beda 10-12), inside Production-Control: the screens open at
https://atc.bedaaps.tech/planning/ after the app's sign-in. No computer runs it any more.

The code lives in the `planner/` folder of the Production-Control repo (ADR 0004); the server builds its image
(`atc-planner`) from here. The database `97_App/data/atc.db`, the plans (`90_Plans`) and the backups (`98_Backup`)
live in the server's volumes and are never in git.

## Develop and test

Python 3.13: `python -m venv .venv`, `pip install -r requirements.txt pytest`, `python 97_App/tools/get_nestbolt.py` (the nesting
engine; without it the nests fall back to rectangles), then from `97_App`:
`python -m pytest tests`, `python -m pytest engine/plan_build/tests`, `python -m pytest engine/scheduler/tests`
(all three, as `planner-image.yml` does).

## Use

1. **New plan**: upload the weekly plan Excel and pick the week sheet. The plan is built by itself
   (scheduler only, under a minute): 30 complete units of each assembly (CF, TC, TN, CB) per day, one week.
2. Open the plan and press **Generate nesting** for the real sheet nesting.
3. A plan with nesting and RELEASE OK can be **Accepted**: what it does not cut becomes backlog that the next plan
   schedules first.
4. **Delete** moves a plan or an uploaded file to `98_Backup` (never erased) and logs it.

## Folder

| path | what |
|---|---|
| `97_App/app.py`, `97_App/core` | the app server (Python standard library) |
| `97_App/engine` | the build engine: scheduler, plan build, nesting (`nestbolt` binary with its licence) |
| `97_App/web` | the screens (Next.js); `web/out` is the built site the server shows |
| `97_App/db`, `97_App/data/atc.db` | the database (source of truth, audit log); the library CSVs are its exports |
| `10_TX_Library`, `02_Machines`, `80_Data_Log` (report gaps) | the library |
| `90_Plans` | plans built by the app (made on first build) |
| `98_Backup` | backups and deleted items (made when needed) |

Rebuild the screens after a change in `97_App/web`: `97_App/tools/build_web.cmd` (needs Node; `get_node.ps1`).

`.gitignore` keeps the factory data out of a repository: the database, uploads, plans and backups.
Settings: `97_App/config.json` (all paths relative to `97_App`).

## Server (Hostinger VPS, D083)

The same app runs on the server in one container (`Dockerfile`), behind the login proxy (Authelia), so it is never
open to the internet without a login. With `PLANNING_SHARED_KEY` set it answers only calls that carry that key (audit H1;
`/api/ping` and `/api/busy` stay open for the start/stop scripts): Production-Control's `/planning` route signs the person
in and adds the key, so the screens are reached only through it. Inside the container it listens on `0.0.0.0:8765` (`ATC_HOST`, `ATC_PORT`). It is published at
`atc.bedaaps.tech/planning` behind Production-Control's login: the proxy strips `/planning` (stripPrefix) and the
screens are built for that prefix (D084, `ATC_BASE_PATH` / `NEXT_PUBLIC_BASE_PATH`, default `/planning`).

- Volumes (survive a redeploy): `/app/97_App/data` (database, uploads, nest cache), `/app/90_Plans`, `/app/98_Backup`.
- First start on an empty data volume: `atc.db` is created from `deploy/seed_atc.db` (the library, no plans or backlog).
  To start from a PC's database instead, copy that `atc.db` into the data volume before the first start.
- LibreOffice (headless) recalculates the plan Excel; Nestbolt (Linux x64) is downloaded during the image build.
- Limit the container (for example 1.5 CPU, 4 GB) so a nesting run never slows Production-Control on the same server.

### Connection to Production-Control (D085-D088)

Set the same secret on both apps: `PLANNING_SHARED_KEY` (sent as `X-Planning-Key`), and on the planner `ATC_APP_URL`
(default `http://127.0.0.1:3000`; `ATC_PUBLIC_URL` = where a browser reaches it, when not the same address: a screen
opened on the planner's own port is sent there). Then Production-Control is the one source of:
- library: `GET /api/planning/library` (ADR 0043): models, cut parts, gaps, laser cut parameters and fin rates live in the app; `core/main_app.sync_library` writes them over `10_TX_Library/` / `02_Machines/` files before every engine run (`runner.engine_env`) and capacity read,
- machines: `GET /api/planning/machines` (Plant setup; `planCode` = library `machine_id`; `machines.csv` keeps the capacity),
- the week's plan: `GET /api/planning/weekly-plan` (New plan → "Take the weekly plan from Production Control"),
- actual cuts (D191): the planner reads them live, `GET /api/planning/actuals?plan=<id>&plan=<id>` (one call: each
  accepted plan's complete units from its own machine records, and each part's pieces cut beyond them, which the next
  build takes off its plan, ADR 0071), at every build and when the New plan page or a plan's Actual cuts tab opens;
  nothing posts them and the Actual cuts screen is read-only. A build waits while Production Control does not answer
  or an accepted plan is not on its machines yet. A re-plan (ADR 0072) comes onto the machines there on its first day:
  until then its cuts are read through the nearest plan of its chain that is on the machines, so a build does not wait for it.
Without the key the planner works alone on its library files and uploads, as before.
