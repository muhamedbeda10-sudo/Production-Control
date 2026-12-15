# Papers come in through the API only: the app's WhatsApp door, its clock and the old report file leave

Beda 15-12, after the review of what the app holds beyond recording and reports (#849, #806): "أول اختيار بس سيب الكلوزينج". Supersedes ADR 0079 (WhatsApp papers wait for Hermes) and changes ADR 0003 (three locks become two).

## Decision

1. **No WhatsApp door in the app.** The Meta webhook, the relay, the waiting papers (`/api/v1/papers`, `waiting_paper_id`) and the WhatsApp number on an account are gone. A paper reaches the app one way: its photo (or Excel file / PDF) by `POST /api/v1/files`, its rows and words by `propose_record_papers`. Hermes keeps its own WhatsApp and sends the alerts it reads (`get_alerts`, `get_missing_papers`) itself. `actingAs` is entered only by the API's token.
2. **No clock.** The tick route, the server clock script and the page ticker are gone; what it pruned is cleared by the write that makes such rows: a file sent to the API clears the files past their 14 days, a sign-in clears the sessions past their day.
3. **No old production report file.** `GET /api/v1/reports/daily.xlsx`, its workbook builder, template and the **Excel lock** are gone: the Production report on Reports (ADR 0107) is the one report, its Excel `GET /api/v1/reports/production.xlsx`. The number lock and the screen lock stay (ADR 0003).
4. Dropped (approved-destructive, backup first): `WaitingPaper`, `WhatsAppMessage`, `AppEvent` (never written), `User.whatsapp`, `AppState.lastTickAt` / `alertsDayISO` / `nudgeDayISO`. The redirect pages of screens long gone (`/dashboard`, `/dashboard/management`, `/dashboard/reports`, `/tracker/assembly`, `/tracker/quality`) are removed.

## Considered Options

- Keep the door for the factory's own SIM (ADR 0079's plan): rejected, it never took a message (0 rows) and Hermes already records through the API; a second way in is a second thing to keep true.
- Keep the clock for housekeeping: rejected, two prunes do not need a process, an endpoint, a secret and a ticker on every open page.
