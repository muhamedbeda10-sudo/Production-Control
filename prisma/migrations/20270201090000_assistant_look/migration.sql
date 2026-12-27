-- The assistant's own query (#1384) reads through views of its own: the open columns of the tables of production, by
-- their own names in a schema of their own, and a role that holds nothing else. The query runs as that role
-- (lib/server/ai/reader.ts), so words typed by people, who typed them and every other table are out of its reach
-- whatever it is written like. The columns: LOOK_COLUMNS in lib/domain/assistant/lookUp.ts. Each view
-- holds a thing once: the whole day apart from the shifts, a recorded row (PaperRow) apart from the orders it went to
-- (FactPaper), and work written with no machine names none. Nothing is changed or dropped.
CREATE SCHEMA IF NOT EXISTS look;

CREATE VIEW look."FactStage" AS SELECT "id", "day", "line", "month", "mo", "soi", "fg", "bom", "status", "planned", "orderDone", "achievement", "component", "stage", "plan", "done", "left", "nextUnit", "madeDay", "madeNight" FROM public."FactStage";
CREATE VIEW look."FactPart" AS SELECT "id", "day", "line", "month", "mo", "fg", "status", "component", "stage", "partsNo", "part", "key", "perUnit", "needed", "done", "left", "next", "missing", "loose" FROM public."FactPart";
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
CREATE VIEW look."FactDay" AS SELECT "day" FROM public."FactDay";
CREATE VIEW look."MachineDowntime" AS SELECT "id", "date", "machineId", "customName", "customDept", "startTime", "endTime", "isOpen", "endDate", "hours", "reasonCode", "shift" FROM public."MachineDowntime";
CREATE VIEW look."Machine" AS SELECT "id", "name", "code", "dept", "center", "active" FROM public."Machine";
CREATE VIEW look."DeptAsk" AS SELECT "id", "line", "mo", "bom", "part", "station", "qty", "doneAt", "askedOn", "due", "ended" FROM public."DeptAsk";
CREATE VIEW look."Target" AS SELECT "id", "line", "stage", "component", "machine", "perDay", "fromDay", "toDay" FROM public."Target";
CREATE VIEW look."Settings" AS SELECT "id", "offDays", "shiftShortH", "shiftLongH", "overtimeH" FROM public."Settings";
CREATE VIEW look."PlantDept" AS SELECT "id", "name", "area" FROM public."PlantDept";
CREATE VIEW look."PlantDeptPaper" AS SELECT "id", "deptId", "line", "dayPaper", "nightPaper" FROM public."PlantDeptPaper";
CREATE VIEW look."LibComponent" AS SELECT "id", "line", "name", "perUnit" FROM public."LibComponent";
CREATE VIEW look."LibRouting" AS SELECT "id", "line", "component", "partNo", "step", "stage", "machines", "finish" FROM public."LibRouting";
CREATE VIEW look."LibMtrItem" AS SELECT "id", "item", "component", "setPart" FROM public."LibMtrItem";
CREATE VIEW look."PaperForm" AS SELECT "id", "name", "line", "stage", "machines", "rev", "columns", "active" FROM public."PaperForm";
CREATE VIEW look."PaperFormCode" AS SELECT "id", "formId", "code", "name", "line", "component", "partNo", "stage", "fg" FROM public."PaperFormCode";

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'assistant_reader') THEN
    CREATE ROLE assistant_reader WITH NOLOGIN;
  END IF;
  GRANT USAGE ON SCHEMA look TO assistant_reader;
  GRANT SELECT ON ALL TABLES IN SCHEMA look TO assistant_reader;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_reader') THEN
    GRANT assistant_reader TO ai_reader;
  END IF;
END $$;
