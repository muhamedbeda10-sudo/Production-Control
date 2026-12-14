# Production-control brief: baseline, page audit, issue register (14-12-2026)

Beda's brief "ATC Production Control | Implementation brief" (17 parts), taken whole on 14-12 (thread "Implement the
full production control brief"). This file is its baseline and its plan: what the app does today, the live figures
before any change, each page's verdict, and the register of findings with the phase that answers each one.

## Decisions that shape the brief here (Beda's, older than the brief)

| Brief asks | Here | Why |
| --- | --- | --- |
| Record Papers screen, image extraction, spreadsheet imports of papers | Not brought back. Every recording check runs on the API's `propose_record_papers` card (Hermes, Claude) | ADR 0077, ADR 0082: no AI in the app, papers come through the API |
| Block / flag / post | New checks **flag** and record; only today's refusals block (shift not started, same paper hash, stage ahead without a reason, malformed Parts #) | Beda 14-12: Hermes's recording must not break |
| MTR Ready vs Done | Ready = left our area (dispatched by production), Done = received at the other end (Beda 14-12). Any MTR line counts as delivered by us, unchanged (Beda 05-12, #293). Views show both | No figure changes |
| Roles, permissions, minimum access | Nothing new | Beda is the only user (14-12) |
| Bell, inbox | Unchanged (the inbox's Reports tab stays, #628 phase 4) | |
| Full end-to-end suites | The brief's numbered examples as small tests (`lib/tracking/briefAcceptance.test.ts` and each phase's own) | Project rule: speed and credit |
| Material cost, scrap mass, skill matrix, operation standard times, machine receipt of a plan, ERP close date | **Not available** on every view that would need them; no figure invented | The factory does not record them |
| Seven TR models without a Parts Map | Shown as missing; no part guessed | Needs Beda's approved BOMs |

## Baseline (live, read only)

Read 14-12-2026 07:30 Riyadh from https://atc.bedaaps.tech (master `c3a8519`) through the API as the owner; files in
`baseline/` (the tools' own answers). Report day 13-12 (newest recorded), day + night.

| Line | Orders open | Planned units | Complete | Remaining | Achievement (stage) | Delayed MOs | At risk | Stopped work |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TR | 60 | 661 | 196 | 465 | 48.9 % | 23 | 11 | 16 |
| LV | 13 | 199 | 13 | 186 | 13.8 % | 0 | 0 | 2 |
| MB | 6 | 12 000 | 240 | 11 760 | 25.7 % | 0 | 0 | 0 |

The Dashboard's month view (all plan months) reads TR 1 359 planned / 894 done / 465 left, 136 MOs (76 finished);
LV 254 / 68 / 186; MB 12 000 / 240 / 11 760. TR components (need / done): CF 661 / 311, TC 660 / 272, TN 660 / 291,
CB 486 / 218, AR 185 / 124, MB 229 / 81.

Stored rows counted (`TrackRowLive`): mtr 9 355, calc 6 076, weekly 2 596, log 1 776, pmap 1 624, count 412, att 193,
plan TX 170 / LV 167 / MB 77, mof 120, lists 170 (deleted on `dev` by #628 phase 4, not yet live).

MTR (counted rows): Done 9 197 rows / 69 749 units, Ready 158 rows / 743 units; 13 text quantities, 81 without an MTR
number, 6 text dates, 9 groups of identical rows (all on Done rows; not yet sorted into genuine repeats and copies).

Parts maps (`check_bom_parts`, TR, 58 active BoMs): 24 findings: 8 BoMs with no map **and** no cut parts
(12008E14M14, 12011E18M14, 71050E11M11, 12011E18M15, 12013E11M12, 44008E11M12, 78006E12M13, 14005E19M16: the brief's
seven plus 14005E19M16), 2 pieces differ, 2 parts on no line, 4 unknown drawings. LV and MB: clean.

Tests before any change: the brief's examples on the rules the app has (`lib/tracking/briefAcceptance.test.ts`, 9 pass).

## Source to balance

```mermaid
flowchart LR
  P[Paper photo<br/>WhatsApp waiting paper] -->|Hermes / Claude<br/>propose_record_papers| R[TrackRow log / att / zero<br/>+ TrackRecording + paper file]
  M[MTR sheet] -->|hourly sync<br/>n8n or POST /api/v1/mtr| T[TrackRow mtr]
  F[Monthly plan files] -->|propose_plan_file / order| PL[TrackRow plan:TX/LV/MB]
  W[Weekly sheet] -->|Orders import| WK[TrackRow weekly]
  S[Factory settings<br/>Parts maps, Planning library] --> E
  C[Floor counts] --> E
  R --> E{{Engine ENG.computeAll<br/>lib/tracking/engine}}
  T --> E
  PL --> E
  WK --> E
  E --> D[Dashboard, Plan Tracker,<br/>Trace, Closing, Capacity]
  E --> X[Excel reports, KPIs,<br/>management report]
  E --> A[Planner actuals<br/>/api/planning/actuals]
  A --> MP[Cutting plans, Machine plan]
```

Every published figure is the engine's answer over the stored rows; a row is voided, never deleted; the number, screen
and Excel locks pin the answer on each recorded day (ADR 0003).

## Page audit

Keep = right as it is; Improve = the brief's phase named; Add = new.

| Page | Decision it serves | Source | Verdict |
| --- | --- | --- | --- |
| Dashboard | Today's output, what is late, by line | engine | Improve (P5: Executive Overview row per line, four readings, top blocker, freshness) |
| Dashboard › Management report + Excel | Management's view | engine, `mof`, `kpis.ts` | Improve (P5: top five exceptions, period vs previous) |
| Dashboards › Closing | What waits for the ERP | engine runs | Keep; P6 adds eligibility / age |
| Plan Tracker (TR / LV / MB, monthly + weekly) | Each MO's stages and balance | engine | Keep; P3 adds kit readiness and the first blocking part |
| Trace | Why a figure is what it is | engine `traceFiguresOf`, BoM map | Keep; P3 links readiness |
| Log, Log › Machine output, Log › MTR | Every recorded row, fix / void | TrackRow | Keep; P6 turns Log › MTR into four views |
| Shifts | Attendance, stops, no production | TrackRow, Downtime | Keep; P7 stop-minute union |
| Closing | ERP closing by hand | closeout rows | Keep; P6 reconciliation |
| Orders | Plan orders read only, weekly import | plan / weekly rows | Improve (P8: compare before import) |
| Plans (cut plans, nesting, Free nesting), planner | Cutting plan | planner | Keep; P8 validation report, P3 Batch Balance |
| Machine plan | Today's cuts per machine | planner plan + papers | Keep; P8 plan states |
| Capacity | Load vs capacity | Plant setup, LineTarget | Improve (P7: minutes, deficit, worst shift, BND-1) |
| Setup: Plant, Planning library, Users, Change history, Flags | Master data | app tables | Keep |
| Data Quality | — | — | **Add** (P4: Overview, Issues, Reconciliation; daily run) |
| Inbox | Reports tab | — | Keep (no bell) |

## Issue register

| # | Finding | Class | Evidence | Phase | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Eight TR BoMs on open orders have no parts map and no cut parts | Master-data gap | `baseline/bomcheck-TR.json` | P3 (coverage KPI), Beda (BOMs) | Open: needs approved BOMs |
| 2 | Recording checks flag repeats and stage order, but the card shows no before / after balance or complete sets | Improvement | `lib/tracking/intake.ts` | P2 | Open |
| 3 | No assembly readiness: whole kits free for transfer, first blocking part per order | Improvement | — | P3 | Open |
| 4 | No Data Quality page or daily reconciliation | Improvement | — | P4 | Open |
| 5 | Delivery KPIs (on-time internal delivery by quantity, overdue quantity, at-risk quantity, kit readiness) not computed | Improvement | `lib/tracking/kpis.ts` has production KPIs only | P5 | Open |
| 6 | MTR raw status not shown beside the count; 13 text quantities, 81 rows without an MTR number, 9 identical groups unsorted | Data quality | MTR baseline above | P4, P6 | Open |
| 7 | Stops: overlaps are refused on write, but no union rule exists for reading stops across machines / shifts | Uncertain | `lib/server/downtimeWrites.ts` | P7 | Done (#692): a machine's timed stops count as their union (`unionHours`, `stopSpanInWindow`) |
| 8 | Capacity in units a day, not minutes; BND-1 load 343 % not yet reproduced | Improvement | brief 11 | P7 | Done (#692): minutes + deficit per resource; BND-1 explained below |
| 9 | Plan file import shows issues but not a diff of changed orders against the plan in force | Improvement | `lib/tracking/planUpload.ts` | P8 | Done (#698): the monthly file's review already listed added / changed / cancelled / not in the file / figures moved; the weekly import now shows its diff against the week as stored, daily targets, days off, late cutting days and the orders it turns Delayed / at risk |
| 10 | Filters / toolbar vary between pages | Improvement | brief 15 | P9 | Open |

## BND-1 load (phase 7, live `get_capacity_day`, 14-12)

BND-1 (Bending presses, 4 units, 88 h = 5,280 min a day) reads **281 %** today (343 % was an older mix). It is the daily
mix at the **management targets**, not a duplicate: TR 23, LV USS 4, MB 300 a day (SMB 150 + DMB 150, the MB target
split, not doubled). The standards give one box ≈ 33 min of press time (159.6 boxes a day if the presses made nothing
else), so the 300 boxes alone need 9,925 min = **188 %** of the presses; USS takes most of the rest. The real box output is
about 75 a day (week 5-8 Dec: 300 boxes in 4 working days, 25 % of target). So either the MB target of 300 a day is out of
reach on these presses, or the SMB / DMB bending times (confidence Low) are too high. SMB / DMB step 5 has no time at all
(gap listed), so the true load is higher still. A forecast, not measured press time: needs Beda's call on the MB target or a
timed run of a box on the press.

## Weekly plan check (phase 8, live W50, 14-12)

W50 as stored: daily component targets **102, 102, 101, 102, 101, 102 = 610**, as the brief states (component targets, not
finished transformers). The cutting lead is the planner's 4 calendar days with a Friday moved back to Thursday
(`tracker_due.cut_due`; the check reads every day off of the settings' week, the same while Friday is the one day off):
a Tuesday oven day cuts by Thursday. The planner does not read the settings' days off, only Friday.

## Open business decisions

- Approved BOMs for the eight TR models above (Beda). Until then they read "no parts map" and their papers by Parts #
  make no units.
