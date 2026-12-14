# A report leaves the app only as a report copy: previewed from its own bytes, checked, then exported

#784, Beda 14-12 (the report preview brief; Excel only, no PDF). Builds on ADR 0003 (one engine, the locks), ADR 0089 (KPIs), ADR 0101 (the Management report) and ADR 0034 (the access matrix).

Until now the Dashboard's two Excel buttons (`/api/report/excel`, `/api/report/management`) built a file and downloaded it at once: nobody saw what was in it, a day with no papers silently gave the newest recorded day's figures, and nothing said whether the day was complete.

## Decision

1. **One path:** Dashboard › Reports › a report › its preview page (`/dashboard/reports`) › Export. Choosing a report downloads nothing. The screens' own Excel buttons and the two routes are gone; the API's `reports/<daily|management>.xlsx` (Claude, Hermes) is unchanged.
2. **A report copy** (`ReportCopy`): the server builds the file once with the one builder (`REPORT_BUILD`, `lib/server/reportFiles.ts`) for one account, report, day and shift, and keeps its bytes with the data version it was made from (`TrackMeta.importedAt`, moved by every paper, plan, MTR row, note or setting) for **60 minutes**. The preview reads the copy's own bytes (`lib/tracking/xlsxPreview.ts`: sheets, rows, frozen headers, merges, number formats), so what is seen is what is exported. A second prepare of the same scope on the same data reuses the copy.
3. **Readiness** (`lib/tracking/reportReadiness.ts`, one rule): **Blocked** = no production recorded on the day asked (never another day in its place), an engine check failed, or an essential sheet failed; **Needs review** = the day's missing papers, production without attendance, Data quality's findings of that day and those lines (rows not counted, copied-looking papers, unallocated rows, parts maps, MTR health), delayed MOs without a reason or a recovery plan, a line without a daily target, an optional sheet that failed (named) or a cut-short file. Each finding opens its own screen (with that screen's rights); nothing is typed into a number. Needs review may be exported; the findings and the optional review note go on the export's audit entry, never into the file or the production log.
4. **Export re-checks** (`exportRefusal`, `lib/domain/reportCopy.ts`): only the account that made the copy (another account's copy answers "not found"), not expired, not Blocked, and the data version still the copy's; otherwise "data changed since this preview" and the person prepares again. Rights `report.read` at prepare, every sheet read and export. Nothing is sent anywhere by itself.
5. **Kept small:** an unexported copy is deleted when expired; an exported one keeps its row (who, report, day, shift, data version, findings, note) and drops its bytes. The table is private to `ai_reader` and audited by hand (only the export is logged).

## Considered Options

- **Preview from the screen's own data, then build the file on export:** what is seen could differ from what is exported (another builder pass, data moved in between). Rejected: the brief asks that the preview match the file.
- **Keep the file on disk (`/app/uploads`):** a second store to clean; a file of ≤ 2 MB fits a row and goes with the database's backup.
- **A PDF / print version:** Beda 14-12: Excel only.

## Consequences

The production report's copy is the whole month's file as before, or the report day alone (#785): the same builder over that day's day, night and whole-day runs, without the month Dashboards (a month of one day would mislead; the KPIs sheet keeps the week and month to that day, as-of figures); a single shift alone is not offered, since the file's whole-day sheets need the whole-day run. The month file's review also names the other days short of papers or attendance. The number, screen and Excel locks are untouched.
