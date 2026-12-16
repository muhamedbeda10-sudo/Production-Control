-- A stop the paper gives no clock time for (Beda 16-12): its duration, reason, day and shift only.
ALTER TABLE "MachineDowntime" ADD COLUMN "shift" VARCHAR(5);
