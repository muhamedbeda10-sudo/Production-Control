-- #628 phase 5: the 10:00 missing-papers nudge claims its factory day as the morning alerts do (expand only).
ALTER TABLE "AppState" ADD COLUMN "nudgeDayISO" TEXT;
