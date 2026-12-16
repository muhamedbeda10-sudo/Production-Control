-- #969: a machine stop keeps the paper it was read from (add-only), so the Log shows it with the paper's rows.
ALTER TABLE "MachineDowntime" ADD COLUMN "recordingId" INTEGER;
ALTER TABLE "MachineDowntime" ADD CONSTRAINT "MachineDowntime_recordingId_fkey" FOREIGN KEY ("recordingId") REFERENCES "TrackRecording"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "MachineDowntime_recordingId_idx" ON "MachineDowntime"("recordingId");

-- the stops already recorded: the paper the same person recorded closest in time (within 15 minutes) before or after
-- the stop, holding rows of the stop's day (a stop and its paper come in together through the API)
UPDATE "MachineDowntime" d SET "recordingId" = (
  SELECT r.id FROM "TrackRecording" r
  WHERE r.kind = 'papers' AND r."byName" = d."recordedBy"
    AND abs(extract(epoch FROM (r."at" - d."createdAt"))) <= 900
    AND EXISTS (SELECT 1 FROM "TrackRow" t WHERE t."recordingId" = r.id AND t.cells->>0 = (d.date::date - DATE '1899-12-30')::text) -- the row's day as its serial (cells[0])
  ORDER BY abs(extract(epoch FROM (r."at" - d."createdAt"))) LIMIT 1
) WHERE d."recordingId" IS NULL AND d."recordedBy" IS NOT NULL;
