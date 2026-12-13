-- A laser's handling time per sheet (#526, ADR 0068; Beda 12-12 card: "Separate handling time per laser").
-- The minutes to load, unload and handle one 1220 x 2440 sheet, beside the cutting speed setting in Plant setup; the
-- planner adds sheets x it to a laser row's minutes (cut_time.py). Learned from the cutting papers and proposed by the
-- assistant on a card; saved only once approved, else typed on Plant setup. NULL = none (0), as before.
-- Expand only. Machine is already audited (audit_table) and read by ai_reader.

-- AlterTable
ALTER TABLE "Machine" ADD COLUMN "handlingMinPerSheet" DOUBLE PRECISION;

ALTER TABLE "Machine" ADD CONSTRAINT "Machine_handlingMinPerSheet_check" CHECK ("handlingMinPerSheet" IS NULL OR ("handlingMinPerSheet" > 0 AND "handlingMinPerSheet" <= 120));
