-- H4: the app rows recorded before the recordings existed are grouped into recordings by when, who and which
-- file(s) (one Confirm of papers = one recordedAt + recordedBy + fromFile). Their papers were not kept: the
-- recording lists the names only. Typed attendance (fromFile 'typed on Shifts') stays without a recording,
-- as it is typed now. Only the new column recordingId is set; no cell changes.
DO $$
DECLARE g RECORD; rid INTEGER;
BEGIN
  FOR g IN
    SELECT "recordedAt" AS at, "recordedBy" AS who, "fromFile" AS ff
    FROM "TrackRow"
    WHERE origin = 'app' AND tab IN ('log', 'att') AND "recordingId" IS NULL AND "recordedAt" IS NOT NULL
      AND COALESCE("fromFile", '') <> 'typed on Shifts'
    GROUP BY 1, 2, 3
    ORDER BY 1
  LOOP
    INSERT INTO "TrackRecording" (kind, at, "byName", files)
    VALUES ('papers', g.at, g.who, COALESCE((
      SELECT jsonb_agg(jsonb_build_object('name', btrim(n), 'url', NULL, 'size', 0))
      FROM unnest(string_to_array(COALESCE(g.ff, ''), ', ')) AS n
      WHERE btrim(n) <> '' AND btrim(n) <> 'typed in the review'), '[]'::jsonb))
    RETURNING id INTO rid;
    UPDATE "TrackRow" SET "recordingId" = rid
    WHERE origin = 'app' AND tab IN ('log', 'att') AND "recordingId" IS NULL
      AND "recordedAt" = g.at AND "recordedBy" IS NOT DISTINCT FROM g.who AND "fromFile" IS NOT DISTINCT FROM g.ff;
  END LOOP;
END $$;
