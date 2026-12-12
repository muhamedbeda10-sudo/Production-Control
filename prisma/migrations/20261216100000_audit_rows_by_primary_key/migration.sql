-- #418 (ADR 0043): every Planning library change in Change history. audit_rows read each row's "id", so the library
-- tables keyed by another column (LibModel.modelId, LibCutPart.partId, LibSheetCutTime.thkMm, LibFinRate.bandId) were
-- not logged (a warning, no AuditLog row). The trigger now takes the table's one-column primary key; every other
-- audited table's is "id", so nothing else changes. Expand only: the function is replaced, no table touched.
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
  pk text;
BEGIN
  BEGIN
    actor := NULLIF(current_setting('app.actor', true), '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    actor := NULL;
  END;
  -- the row's key: the table's one-column primary key, else "id"
  pk := COALESCE((SELECT a.attname
                    FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
                   WHERE i.indrelid = TG_RELID AND i.indisprimary AND i.indnatts = 1), 'id');
  -- each touched row as it was and as it is, the clock's columns left out
  src := CASE TG_OP
    WHEN 'INSERT' THEN 'SELECT NULL::jsonb AS was, to_jsonb(n) - $1 AS now_ FROM audit_new n'
    WHEN 'DELETE' THEN 'SELECT to_jsonb(o) - $1 AS was, NULL::jsonb AS now_ FROM audit_old o'
    ELSE format('SELECT to_jsonb(o) - $1 AS was, to_jsonb(n) - $1 AS now_ FROM audit_old o JOIN audit_new n ON n.%1$I = o.%1$I', pk)
  END;
  -- run as text: the transition tables' row type differs from table to table.
  -- The rows are materialized once: left inline, each row's JSON would be
  -- built again for every column it is compared on.
  EXECUTE format($q$
    WITH r AS MATERIALIZED (%s)
    INSERT INTO "AuditLog" ("table", "rowId", "action", "actorId", "actorName", "via", "subject", "changed", "before", "after", "reason", "line")
    SELECT $2,
      -- a number key as it reads (1.5, not 1.500…: a DECIMAL(65,30) key)
      CASE WHEN jsonb_typeof(x.k) = 'number' THEN trim_scale((x.k #>> '{}')::numeric)::text ELSE x.k #>> '{}' END,
      $3, $4, $5, $6,
      left((SELECT NULLIF(btrim(x.cur ->> s.c), '')
              FROM unnest($7) WITH ORDINALITY AS s(c, i)
             WHERE NULLIF(btrim(x.cur ->> s.c), '') IS NOT NULL
             ORDER BY s.i LIMIT 1), 200),
      ch.keys, r.was - $8, r.now_ - $8, $9,
      CASE WHEN x.cur ->> 'line' IN ('TR', 'LV', 'MB') THEN x.cur ->> 'line' END
    FROM r
    -- the row as it is (as it was, when deleted) and its key
    CROSS JOIN LATERAL (SELECT COALESCE(r.now_, r.was) AS cur, COALESCE(r.now_, r.was) -> $10 AS k) x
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
        left(NULLIF(btrim(actor ->> 'reason'), ''), 300), pk;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'audit_rows: % on % not logged: %', TG_OP, TG_TABLE_NAME, SQLERRM;
  RETURN NULL;
END
$_$;
