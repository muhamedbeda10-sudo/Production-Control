# Live check — local run, 10-12-2026

Setup: `dev` at `7491bd0`, `next dev` on a throwaway local PostgreSQL 16, all 27 migrations applied, the app seeded itself from `data/tracking/sheet-final-2026-12-09.json.gz` (20,364 rows). Two accounts were used: an owner, and a viewer with no perms and no hidden tabs. Playwright visited 26 routes at 1440×900 in light and dark and at 390×844 on mobile. axe-core 4 scanned the light and dark runs.

| ID | Sev | Where | Finding |
|---|---|---|---|
| LIVE-1 | High | GHCR | `ghcr.io/muhamedbeda10-sudo/production-control` hands out an anonymous pull token and lists its tags without login: the package is public. `Dockerfile` runs `COPY . .`, and `.dockerignore` does not exclude `data/` or `tests/`. `master` tracks `data/tracking/sheet-final-2026-12-09.json.gz`, which holds customers, MOs, the log and attendance, and `tests/fixtures/tracking/inputs-2026-12-09.json.gz`. `atc-planner` refuses anonymous access, so it is private. (Confirms SEC-4.) |
| LIVE-2 | Medium | `/` first load | React hydration mismatch in the console: "A tree hydrated but some attributes of the server rendered HTML didn't match". |
| LIVE-3 | Medium | sidebar (`components/AppNav.tsx`) | axe `link-name` on every page: the 6 collapsed sidebar links have no accessible name, so a screen reader hears "link". |
| LIVE-4 | Medium | access model | A new account with no perms sees the Dashboard, the Plan Tracker, search, the Excel report (`/api/report/excel`, 200) and planning capacity (`/api/planning/capacity`, 200). This is by design ("empty = sees everything") but it is not least privilege. |
| LIVE-5 | Low | `/admin/*`, `/orders`, `/ai` as the viewer | The URL stays `/admin/users` and so on, but the page shows the Plan Tracker. There is no "no access" message, which is confusing. |
| LIVE-6 | Medium | Plan Tracker stage cells | axe `color-contrast`: 58 nodes in light (#3b7b61 on #dae8e0 = 3.96:1) and 32 in dark (#62b58b on #2f4339 = 4.28:1). The Shifts day strip has 30 nodes (#af452f on #fbd9d3 = 4.29:1 at 10px), the Dashboard has 29 (#1a8150 on #f3f4f6 = 4.43:1) and the user avatar has 1 (white on #d97706 = 3.18:1). |
| LIVE-7 | Low | Shifts | axe `aria-allowed-attr` (critical): `aria-pressed` sits on a link (`.is-on`). axe also reports `label-content-name-mismatch` on 31 nodes. `/shifts?view=downtime` still shows the attendance h1. |
| LIVE-8 | Low | `/ai`, `/inbox` | No `<h1>`. On `/ai` the chat textarea has no label (axe `label`, critical). |
| LIVE-9 | Low | LV Plan Tracker | It has a Weld column but no Weld KPI card (only Punch, Bend and Paint). The card reads "12,205 bended", which should say "bent". The Week column is "—" on every row. README says LV panels are no longer welded, while the app and the Shifts departments ("Welding USS/LV") weld them. |
| LIVE-10 | Low | `/lv`, unknown routes | The bare Next 404 shows: there is no `app/not-found.tsx`. (`/report/x`, `/worklist` and `/handover` redirect correctly.) |
| LIVE-11 | Info | `/api/tracking/warm` | Open without sign-in (204) by design. It does real work only when the inputs are not loaded yet (first start, about 2 s). Low risk. |

Mobile: no page scrolls sideways at 390px. The bottom tab bar works. The Plan Tracker's pinned columns are not pinned below 1024px (see UI-25).
Load times in dev (warm): 0.6–1.4 s a page. The first compile of each page is slower.
`/planner` returns 502 locally because the planner service was not running. That is expected and not a finding.
