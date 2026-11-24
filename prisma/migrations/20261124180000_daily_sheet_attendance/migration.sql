-- Attendance by department: a department's day as a whole — its total
-- man-power, present, absent and the people on overtime — typed on the
-- Shifts tab (source 'manual') or uploaded with the daily production report on
-- the Plan Tracker (source 'sheet'), kept with its man-hours in DeptDayHours.
-- Nullable — every older day summed from the per-worker roster stays as it is.

ALTER TABLE "DeptDayHours" ADD COLUMN "roster" INTEGER;
ALTER TABLE "DeptDayHours" ADD COLUMN "absent" INTEGER;
ALTER TABLE "DeptDayHours" ADD COLUMN "overtime" INTEGER;
ALTER TABLE "DeptDayHours" ADD COLUMN "overtimeH" DOUBLE PRECISION;
