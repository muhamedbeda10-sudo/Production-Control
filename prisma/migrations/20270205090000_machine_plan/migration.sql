-- The plan of the machines (ADR 0153). Two new tables, empty: nothing is changed or dropped, and the release before this
-- one runs beside them.

-- What a person arranged on a machine (or a station that writes no machine): its jobs in their turn and its crew a shift.
CREATE TABLE "MachineQueue" (
    "id" SERIAL NOT NULL,
    "machine" TEXT NOT NULL,
    "jobs" JSONB NOT NULL DEFAULT '[]',
    "crewDay" INTEGER,
    "crewNight" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MachineQueue_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MachineQueue_check" CHECK ("machine" <> '' AND jsonb_typeof("jobs") = 'array' AND ("crewDay" IS NULL OR "crewDay" BETWEEN 0 AND 99) AND ("crewNight" IS NULL OR "crewNight" BETWEEN 0 AND 99))
);
CREATE UNIQUE INDEX "MachineQueue_machine_key" ON "MachineQueue"("machine");

-- An approved day of a machine: its jobs as they stood when the person approved them.
CREATE TABLE "MachineDayPlan" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "machine" TEXT NOT NULL,
    "jobs" JSONB NOT NULL,
    "approvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MachineDayPlan_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MachineDayPlan_check" CHECK ("machine" <> '' AND jsonb_typeof("jobs") = 'array' AND jsonb_array_length("jobs") > 0)
);
CREATE UNIQUE INDEX "MachineDayPlan_day_machine_key" ON "MachineDayPlan"("day", "machine");

-- Every change in Change history (who, when, old -> new): an approval taken back keeps its day there.
SELECT audit_table('MachineQueue', 'id');
SELECT audit_table('MachineDayPlan', 'id');

-- No person's data in them but who arranged and who approved.
GRANT SELECT ON TABLE public."MachineQueue" TO ai_reader;
GRANT SELECT ON TABLE public."MachineDayPlan" TO ai_reader;
