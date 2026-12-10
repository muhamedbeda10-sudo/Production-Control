# MTR rows are pulled hourly from the MTR sheet by row key

Formerly D224.

The MTR (material transfer) sheet is owned by another department, so the app copies it rather than replacing it. Every hour n8n calls `POST /api/tracking/mtr-sync` (Bearer `MTR_SYNC_TOKEN`); the app reads the sheet with its service account and upserts by a stable row key (MTR# | SOI# | MSN# | Product Name | Product CODE). Rows are paired only when the match is unique, never guessed; a row gone from the sheet is kept with origin `sheet-gone` and not counted, so the engine's MTR rows equal the sheet's. Text dates are read as days, a typo is corrected only when unambiguous, otherwise the row is left out and logged. Details in `docs/features/23-mtr-sync.md`.

## Consequences

- Every `TrackRow` reader counts through `COUNTED` / `fromRows` (`lib/tracking/inputs.ts`), held by `tests/trackRowReaders.test.ts`.
