-- #289 (AUD-1, docs/audit-log.md): why a change was made and which line it is on, kept beside who.
-- Expand only: two nullable columns; nothing dropped or renamed.
ALTER TABLE "AuditLog" ADD COLUMN "reason" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN "line" TEXT;

-- The trigger fills them too: the reason the app named for the transaction (app.actor's "reason", lib/db.ts
-- withAuditReason), the line off the row's own `line` column when it holds one (TR | LV | MB, ADR 0026).
CREATE OR REPLACE FUNCTION public.audit_rows() RETURNS trigger
    LANGUAGE plpgsql
    SET jit TO 'off'
    AS $_$
DECLARE
  subject_cols text[] := string_to_array(COALESCE(TG_ARGV[0], ''), ',');
  secret text[] := string_to_array(COALESCE(TG_ARGV[1], ''), ',');
  ignored text[] := string_to_array(COALESCE(TG_ARGV[2], ''), ',') || ARRAY['updatedAt'];
  actor jsonb;
  src text;
BEGIN
  BEGIN
    actor := NULLIF(current_setting('app.actor', true), '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    actor := NULL;
  END;
  -- each touched row as it was and as it is, the clock's columns left out
  src := CASE TG_OP
    WHEN 'INSERT' THEN 'SELECT NULL::jsonb AS was, to_jsonb(n) - $1 AS now_ FROM audit_new n'
    WHEN 'DELETE' THEN 'SELECT to_jsonb(o) - $1 AS was, NULL::jsonb AS now_ FROM audit_old o'
    ELSE 'SELECT to_jsonb(o) - $1 AS was, to_jsonb(n) - $1 AS now_ FROM audit_old o JOIN audit_new n ON n.id = o.id'
  END;
  -- run as text: the transition tables' row type differs from table to table.
  -- The rows are materialized once: left inline, each row's JSON would be
  -- built again for every column it is compared on.
  EXECUTE format($q$
    WITH r AS MATERIALIZED (%s)
    INSERT INTO "AuditLog" ("table", "rowId", "action", "actorId", "actorName", "via", "subject", "changed", "before", "after", "reason", "line")
    SELECT $2, COALESCE(r.now_, r.was) ->> 'id', $3, $4, $5, $6,
      left((SELECT NULLIF(btrim(COALESCE(r.now_, r.was) ->> s.c), '')
              FROM unnest($7) WITH ORDINALITY AS s(c, i)
             WHERE NULLIF(btrim(COALESCE(r.now_, r.was) ->> s.c), '') IS NOT NULL
             ORDER BY s.i LIMIT 1), 200),
      ch.keys, r.was - $8, r.now_ - $8, $9,
      CASE WHEN COALESCE(r.now_, r.was) ->> 'line' IN ('TR', 'LV', 'MB') THEN COALESCE(r.now_, r.was) ->> 'line' END
    FROM r
    CROSS JOIN LATERAL (
      -- an update's changed columns, a secret one by its name alone
      SELECT COALESCE(array_agg(k ORDER BY k), ARRAY[]::text[]) AS keys
        FROM jsonb_object_keys(COALESCE(r.now_, '{}'::jsonb)) AS k
       WHERE r.was IS NOT NULL AND r.now_ IS NOT NULL AND r.was -> k IS DISTINCT FROM r.now_ -> k
    ) ch
    WHERE $3 <> 'update' OR cardinality(ch.keys) > 0
  $q$, src)
  USING ignored, TG_TABLE_NAME::text, lower(TG_OP),
        CASE WHEN (actor ->> 'id') ~ '^[0-9]+$' THEN (actor ->> 'id')::int END,
        left(actor ->> 'name', 200), left(actor ->> 'via', 40), subject_cols, secret,
        left(NULLIF(btrim(actor ->> 'reason'), ''), 300);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'audit_rows: % on % not logged: %', TG_OP, TG_TABLE_NAME, SQLERRM;
  RETURN NULL;
END
$_$;

-- The writes #289 found unlogged: the workers list and the assistant's settings (its secrets by name only, the
-- clock's tick and the weekly ideas' claim left out). AiAccess has no `id` column, so the app logs it (audited()).
SELECT audit_table('Worker', 'name,empId');
SELECT audit_table('AiSettings', '', 'apiKeyEnc,apiKeyHint,dbPassword,tickSecretHash', 'lastTickAt,ideasWeekISO');
