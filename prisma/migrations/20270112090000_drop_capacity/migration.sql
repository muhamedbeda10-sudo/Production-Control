-- approved-destructive: #838
-- Capacity leaves the app with the Orders screen (Beda 15-12, #838, ADR 0111): its setup (the items, their route steps,
-- the labour pools' man-hours, the saved simulations), the fin machine's rates (LibFinRate: read only by Capacity; the
-- cutting planner keeps its own copy, ADR 0110) and the machine fields only Capacity edited (units, shifts a day, the
-- shift's and the overtime's hours, availability). Dropping a table removes its audit trigger and its ai_reader grant
-- with it; its past changes stay in Change history.
DROP TABLE IF EXISTS "CapStep";
DROP TABLE IF EXISTS "CapItem";
DROP TABLE IF EXISTS "CapLabour";
DROP TABLE IF EXISTS "CapScenario";
DROP TABLE IF EXISTS "LibFinRate";

ALTER TABLE "Machine" DROP COLUMN IF EXISTS "units",
DROP COLUMN IF EXISTS "shiftsPerDay",
DROP COLUMN IF EXISTS "shiftHours",
DROP COLUMN IF EXISTS "otHours",
DROP COLUMN IF EXISTS "availPct";
