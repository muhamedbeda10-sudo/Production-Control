# The floor's records and the plan on the machines through API cards

Phase 1 of the one-source-of-truth programme (#628). Issue #633. Builds on ADR 0061 (cards with the person's rights) and ADR 0076 (the API).

## Decision

1. What the screens record by hand gets a card each, prepared by the screen's own checks and saved by the screen's own write: `propose_no_production` (Shifts), `propose_delay_note` (Management report), `propose_machine_stop` / `propose_stop_end` (Shifts' stops), `propose_closing_rows` (Closing: ERP MO, status, note), `propose_plan_on_machines` (Machine plan → From Planning); read `get_machine_stops`.
2. The writes moved out of `app/` so the page and the card share one place: `lib/server/downtimeWrites.ts`, `lib/server/closeoutWrites.ts`, `assertMayTickNoProduction` (`lib/server/zeroPapers.ts`), `planImportText` (`lib/server/cutPlan.ts`). No rule changed.
3. New matrix actions without a key of their own: `shifts.noProduction`, `shifts.stops` (the department's shift key decides), `closeout.write` (the rows' line Closing key decides).
4. Hermes has no approve rights: its cards wait for the person. Sheets per laser per shift: postponed (Beda 14-12).
