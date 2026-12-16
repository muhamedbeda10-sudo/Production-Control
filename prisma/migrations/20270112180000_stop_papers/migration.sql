-- Beda 16-12 (#977): every machine stop read from a paper opens that paper. The back-fill of 20270112160000 matched by
-- time and missed or mis-linked the stops typed later than their paper; each is set here to the paper its note names
-- (the stop's own words guard each line, so another database is left as it is).
UPDATE "MachineDowntime" SET "recordingId" = 21  WHERE id = 1 AND reason LIKE 'Blanking paper 13-12 day%'   AND EXISTS (SELECT 1 FROM "TrackRecording" WHERE id = 21);
UPDATE "MachineDowntime" SET "recordingId" = 47  WHERE id = 2 AND reason LIKE 'Blanking day paper 14-12%'   AND EXISTS (SELECT 1 FROM "TrackRecording" WHERE id = 47);
UPDATE "MachineDowntime" SET "recordingId" = 47  WHERE id = 3 AND reason LIKE 'Blanking NIGHT paper 14-12%' AND EXISTS (SELECT 1 FROM "TrackRecording" WHERE id = 47);
UPDATE "MachineDowntime" SET "recordingId" = 98  WHERE id = 4 AND reason LIKE 'Blanking day paper 15-12%'   AND EXISTS (SELECT 1 FROM "TrackRecording" WHERE id = 98);
UPDATE "MachineDowntime" SET "recordingId" = 102 WHERE id = 5 AND reason LIKE 'Blanking NIGHT paper 15-12%' AND EXISTS (SELECT 1 FROM "TrackRecording" WHERE id = 102);
UPDATE "MachineDowntime" SET "recordingId" = 112 WHERE id = 6 AND reason LIKE 'MB press day paper 15-12%'    AND EXISTS (SELECT 1 FROM "TrackRecording" WHERE id = 112);
