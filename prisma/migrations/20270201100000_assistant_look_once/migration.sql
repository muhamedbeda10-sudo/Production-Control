-- The trial of the assistant's own query (#1384) added figures twice: a machine's day stands three times in FactMachine
-- (the whole day, Day, Night), and a recorded row stands in FactPaper once for each order it was placed on. So its views
-- hold each thing once: the whole day apart from the shifts, a recorded row (PaperRow) apart from where it went
-- (FactPaper), and work written with no machine names none. Only views of the schema `look` change; no table does.
-- The columns: LOOK_COLUMNS in lib/domain/assistant/lookUp.ts.
DROP VIEW look."FactPaper", look."FactDept", look."FactMachine", look."FactAttendance", look."FactShift", look."FactShiftStage";

CREATE VIEW look."PaperRow" AS SELECT DISTINCT ON ("day", "logRow") "day", "logRow", "rowNo", "shift", "stage", "paperStage", nullif("machine", '') AS "machine", "line", "moWritten", "fg", "bom", "partsNo", "part", "qty", "check" FROM public."FactPaper" ORDER BY "day", "logRow", "id";
CREATE VIEW look."FactPaper" AS SELECT "day", "logRow", "counted", "mo", "units" FROM public."FactPaper";
CREATE VIEW look."FactDept" AS SELECT "day", "group", "dept", "stage", "component", "label", "units", "pieces", "counted", "target", "achieved", "overDay", "overNight" FROM public."FactDept" WHERE "shift" = '';
CREATE VIEW look."FactDeptShift" AS SELECT "day", "shift", "group", "dept", "stage", "component", "label", "units", "pieces", "counted", "target", "achieved" FROM public."FactDept" WHERE "shift" <> '';
CREATE VIEW look."FactMachine" AS SELECT "day", "stage", nullif("machine", '(no machine)') AS "machine", "line", "fgBom", "mo", "part", "dayPcs", "nightPcs" FROM public."FactMachine" WHERE "shift" = '';
CREATE VIEW look."FactAttendance" AS SELECT "day", "area", "dept", "total", "present", "absent", "vacation", "rental", "overtime", "leadman" FROM public."FactAttendance" WHERE "shift" = '';
CREATE VIEW look."FactAttendanceShift" AS SELECT "day", "shift", "area", "dept", "total", "present", "absent", "vacation", "rental", "overtime", "leadman" FROM public."FactAttendance" WHERE "shift" <> '';
CREATE VIEW look."FactDayTotal" AS SELECT "day", "machines", "entries", "issues", "supplied", "present", "presentTR", "presentLV", "absent" FROM public."FactShift" WHERE "shift" = '';
CREATE VIEW look."FactShift" AS SELECT "day", "shift", "machines", "entries", "issues", "supplied", "present", "presentTR", "presentLV", "absent" FROM public."FactShift" WHERE "shift" <> '';
CREATE VIEW look."FactShiftStage" AS SELECT "day", "stage", "pieces", "dayPieces", "nightPieces" FROM public."FactShiftStage" WHERE "shift" = '';

GRANT SELECT ON ALL TABLES IN SCHEMA look TO assistant_reader;
