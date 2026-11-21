-- Standard Times & Capacity and the Machines & Lines screen are gone from the
-- app, and with them everything built on them: the weekly plan's capacity
-- check, the what-ifs and the planning-control figures, the calibration, the
-- earned hours and efficiency, and the cockpit's stored trend. The machines
-- themselves stay, a fixed list the shift log's machine stops are recorded on;
-- their settings (rules, per-item hours, available hours a day) go.

DROP TABLE IF EXISTS "StdTime";
DROP TABLE IF EXISTS "LvStdTime";
DROP TABLE IF EXISTS "StdFgMap";
DROP TABLE IF EXISTS "StageCapacity";
DROP TABLE IF EXISTS "CenterStdTime";
DROP TABLE IF EXISTS "MachineRule";
DROP TABLE IF EXISTS "MachineItemTime";
DROP TABLE IF EXISTS "SimScenario";
DROP TABLE IF EXISTS "KpiSnapshot";

ALTER TABLE "Machine" DROP COLUMN IF EXISTS "hoursPerDay";
