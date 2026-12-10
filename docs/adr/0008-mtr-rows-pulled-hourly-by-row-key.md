# MTR rows are pulled hourly from the MTR sheet by row key

Formerly D224.

The MTR (material transfer) sheet is owned by another department, so the app copies it rather than replacing it: every hour it reads the sheet and upserts by a stable row key. Rows are paired only when the match is unique, never guessed, and a row gone from the sheet is kept but not counted, so the engine's MTR rows equal the sheet's. The details (the key, dates, typos, the endpoint): `docs/features/23-mtr-sync.md`.
