-- The assistant's read-only login (ai_reader) reads the tracking rows the engine counts, and nothing of the MTR sync's
-- run log (D224, Codex's 4th review). 0_init's ALTER DEFAULT PRIVILEGES gave it SELECT on both tables when they were
-- made; that default stays for new tables, so it is revoked here by name.
-- "TrackRowLive": the rows of "TrackRow" the engine counts (lib/tracking/inputs.ts COUNTED / fromRows): no
-- 'sheet-gone' row, no voided row. A view reads with its owner's rights, so ai_reader needs no grant on "TrackRow".
-- security_barrier: the view's filter runs before any condition of the query, so no function in a query's WHERE sees
-- a row the view leaves out. SELECT * is fixed when the view is made: a column added to "TrackRow" later is added
-- here by re-making the view. CREATE OR REPLACE (same columns): a retried run of this migration does not fail.
CREATE OR REPLACE VIEW "TrackRowLive" WITH (security_barrier) AS
  SELECT * FROM "TrackRow" WHERE "origin" IS DISTINCT FROM 'sheet-gone' AND "voidedAt" IS NULL;

-- the rights only where the role exists (0_init makes it; a database without it still takes this migration)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_reader') THEN
    REVOKE ALL ON TABLE "TrackRow" FROM ai_reader;
    REVOKE ALL ON TABLE "MtrSyncRun" FROM ai_reader;
    GRANT SELECT ON TABLE "TrackRowLive" TO ai_reader;
  END IF;
END $$;
