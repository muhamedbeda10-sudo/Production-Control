-- The assistant's read-only login (ai_reader) reads a table only when a migration grants it by name (SEC-5).
-- Until now 0_init's default privilege made every table a later migration created readable to it with no review:
-- a future table holding something private would have been open to the assistant's SQL the day it was made.
-- The default privilege is taken back, and the tables the later migrations made are granted one by one, as they
-- are readable today (nothing that was readable is closed here; the per-person closure stays in the app,
-- lib/domain/ai.ts AI_TAB_TABLES / AI_PERM_TABLES). A new table is closed to ai_reader until its migration adds
-- `GRANT SELECT ON TABLE public."<Table>" TO ai_reader;` — or lists it in AI_PRIVATE_TABLES
-- (lib/domain/aiSchema.test.ts fails on a table that is neither).

-- the default privilege 0_init set, for the role that runs the migrations
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM ai_reader;

-- the same default set by any other role (a database restored or migrated under another owner); a role this one
-- may not change is left as it is, with a notice
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT DISTINCT pg_get_userbyid(d.defaclrole) AS owner
    FROM pg_default_acl d
    JOIN pg_namespace n ON n.oid = d.defaclnamespace AND n.nspname = 'public'
    WHERE d.defaclobjtype = 'r' AND EXISTS (
      SELECT 1 FROM aclexplode(d.defaclacl) a WHERE a.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'ai_reader')
    )
  LOOP
    BEGIN
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE SELECT ON TABLES FROM ai_reader', r.owner);
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'ai_reader: the default privilege of role % is left as it is (not this role''s to change)', r.owner;
    END;
  END LOOP;
END $$;

-- the tables made after 0_init that the assistant reads today, granted by name
GRANT SELECT ON TABLE public."ClosedBaseline" TO ai_reader;
GRANT SELECT ON TABLE public."ClosedBaselineRun" TO ai_reader;
GRANT SELECT ON TABLE public."BomPrepEvent" TO ai_reader;
GRANT SELECT ON TABLE public."ImportFile" TO ai_reader;
GRANT SELECT ON TABLE public."Site" TO ai_reader;
GRANT SELECT ON TABLE public."WorkCenter" TO ai_reader;
GRANT SELECT ON TABLE public."WorkerMachine" TO ai_reader;
GRANT SELECT ON TABLE public."CutPlan" TO ai_reader;
GRANT SELECT ON TABLE public."CutPlanLine" TO ai_reader;
GRANT SELECT ON TABLE public."CutPlanRecord" TO ai_reader;
GRANT SELECT ON TABLE public."CapItem" TO ai_reader;
GRANT SELECT ON TABLE public."CapStep" TO ai_reader;
GRANT SELECT ON TABLE public."CapLabour" TO ai_reader;
GRANT SELECT ON TABLE public."CapScenario" TO ai_reader;
GRANT SELECT ON TABLE public."PartRecord" TO ai_reader;
GRANT SELECT ON TABLE public."ProductionLogLine" TO ai_reader;
-- "TrackRow" is read through its view "TrackRowLive" alone (20261211090000_ai_reader_counted_rows, D224): no grant here
GRANT SELECT ON TABLE public."TrackMeta" TO ai_reader;
GRANT SELECT ON TABLE public."TrackRecording" TO ai_reader;
