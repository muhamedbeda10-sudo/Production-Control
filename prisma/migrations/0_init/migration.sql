-- The whole database as one migration: every table, index, view, function,
-- trigger and grant, and the reference rows the app starts with.

-- The login the assistant reads the database through (its password is set
-- at the end, from the settings row).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_reader') THEN
    CREATE ROLE ai_reader WITH NOLOGIN;
  END IF;
END $$;

--
--

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: audit_rows(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_rows() RETURNS trigger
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
    INSERT INTO "AuditLog" ("table", "rowId", "action", "actorId", "actorName", "via", "subject", "changed", "before", "after")
    SELECT $2, COALESCE(r.now_, r.was) ->> 'id', $3, $4, $5, $6,
      left((SELECT NULLIF(btrim(COALESCE(r.now_, r.was) ->> s.c), '')
              FROM unnest($7) WITH ORDINALITY AS s(c, i)
             WHERE NULLIF(btrim(COALESCE(r.now_, r.was) ->> s.c), '') IS NOT NULL
             ORDER BY s.i LIMIT 1), 200),
      ch.keys, r.was - $8, r.now_ - $8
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
        left(actor ->> 'name', 200), left(actor ->> 'via', 40), subject_cols, secret;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'audit_rows: % on % not logged: %', TG_OP, TG_TABLE_NAME, SQLERRM;
  RETURN NULL;
END
$_$;

--
-- Name: audit_table(text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_table(tbl text, subject_cols text, secret_cols text DEFAULT ''::text, clock_cols text DEFAULT ''::text) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
  EXECUTE format('CREATE TRIGGER %I AFTER INSERT ON %I REFERENCING NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION audit_rows(%L, %L, %L)', tbl || '_audit_ins', tbl, subject_cols, secret_cols, clock_cols);
  EXECUTE format('CREATE TRIGGER %I AFTER UPDATE ON %I REFERENCING OLD TABLE AS audit_old NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION audit_rows(%L, %L, %L)', tbl || '_audit_upd', tbl, subject_cols, secret_cols, clock_cols);
  EXECUTE format('CREATE TRIGGER %I AFTER DELETE ON %I REFERENCING OLD TABLE AS audit_old FOR EACH STATEMENT EXECUTE FUNCTION audit_rows(%L, %L, %L)', tbl || '_audit_del', tbl, subject_cols, secret_cols, clock_cols);
END
$$;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: AiAccess; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiAccess" (
    "userId" integer NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    "monthlyUsd" double precision DEFAULT 0 NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "dailyUsd" double precision DEFAULT 0 NOT NULL
);

--
-- Name: AiAction; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiAction" (
    id integer NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "userId" integer NOT NULL,
    "conversationId" integer,
    "toolUseId" text,
    "automationId" integer,
    tool text NOT NULL,
    input jsonb NOT NULL,
    title text NOT NULL,
    summary text NOT NULL,
    changes jsonb NOT NULL,
    risk text NOT NULL,
    snapshot jsonb,
    status text DEFAULT 'proposed'::text NOT NULL,
    auto boolean DEFAULT false NOT NULL,
    "expiresAt" timestamp(3) without time zone,
    "decidedAt" timestamp(3) without time zone,
    "executedAt" timestamp(3) without time zone,
    result text,
    error text,
    undo jsonb,
    "undoOfId" integer,
    "undoneAt" timestamp(3) without time zone,
    "reportedAt" timestamp(3) without time zone
);

--
-- Name: AiAction_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiAction_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiAction_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiAction_id_seq" OWNED BY public."AiAction".id;

--
-- Name: AiCheck; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiCheck" (
    id integer NOT NULL,
    question text NOT NULL,
    expect text NOT NULL,
    "referenceSql" text,
    active boolean DEFAULT true NOT NULL,
    "createdBy" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "lastRunAt" timestamp(3) without time zone,
    "lastPass" boolean,
    "lastAnswer" text,
    "lastWhy" text,
    "lastModel" text,
    "lastCostUsd" double precision
);

--
-- Name: AiCheck_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiCheck_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiCheck_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiCheck_id_seq" OWNED BY public."AiCheck".id;

--
-- Name: AiConversation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiConversation" (
    id integer NOT NULL,
    "userId" integer NOT NULL,
    title text NOT NULL,
    model text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    pinned boolean DEFAULT false NOT NULL,
    scenario jsonb
);

--
-- Name: AiConversation_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiConversation_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiConversation_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiConversation_id_seq" OWNED BY public."AiConversation".id;

--
-- Name: AiFeedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiFeedback" (
    id integer NOT NULL,
    "userId" integer,
    "conversationId" integer,
    turn integer NOT NULL,
    rating text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    question text NOT NULL,
    answer text NOT NULL,
    model text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: AiFeedback_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiFeedback_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiFeedback_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiFeedback_id_seq" OWNED BY public."AiFeedback".id;

--
-- Name: AiFile; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiFile" (
    id integer NOT NULL,
    "userId" integer NOT NULL,
    "conversationId" integer,
    name text NOT NULL,
    kind text NOT NULL,
    type text NOT NULL,
    size integer NOT NULL,
    sha256 text NOT NULL,
    data bytea NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    tokens integer,
    "automationId" integer,
    "jobId" integer
);

--
-- Name: AiFile_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiFile_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiFile_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiFile_id_seq" OWNED BY public."AiFile".id;

--
-- Name: AiInboxItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiInboxItem" (
    id integer NOT NULL,
    "userId" integer NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    "fromName" text,
    "automationId" integer,
    "runId" integer,
    "actionIds" integer[] DEFAULT ARRAY[]::integer[],
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "readAt" timestamp(3) without time zone,
    "pushedAt" timestamp(3) without time zone,
    "fromUserId" integer,
    "taskId" integer,
    "fileIds" integer[] DEFAULT ARRAY[]::integer[],
    "reminderId" integer
);

--
-- Name: AiInboxItem_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiInboxItem_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiInboxItem_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiInboxItem_id_seq" OWNED BY public."AiInboxItem".id;

--
-- Name: AiJob; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiJob" (
    id integer NOT NULL,
    "userId" integer NOT NULL,
    title text NOT NULL,
    instruction text NOT NULL,
    line text,
    status text DEFAULT 'queued'::text NOT NULL,
    legs integer DEFAULT 0 NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    failures integer DEFAULT 0 NOT NULL,
    history jsonb DEFAULT '[]'::jsonb NOT NULL,
    "fileIds" integer[] DEFAULT ARRAY[]::integer[],
    "actionIds" integer[] DEFAULT ARRAY[]::integer[],
    "costUsd" double precision DEFAULT 0 NOT NULL,
    error text,
    "lockedUntil" timestamp(3) without time zone,
    "inboxId" integer,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "startedAt" timestamp(3) without time zone,
    "finishedAt" timestamp(3) without time zone,
    "conversationId" integer
);

--
-- Name: AiJob_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiJob_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiJob_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiJob_id_seq" OWNED BY public."AiJob".id;

--
-- Name: AiMemory; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiMemory" (
    id integer NOT NULL,
    "userId" integer NOT NULL,
    text text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: AiMemory_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiMemory_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiMemory_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiMemory_id_seq" OWNED BY public."AiMemory".id;

--
-- Name: AiMessage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiMessage" (
    id integer NOT NULL,
    "conversationId" integer NOT NULL,
    role text NOT NULL,
    content jsonb NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: AiMessage_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiMessage_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiMessage_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiMessage_id_seq" OWNED BY public."AiMessage".id;

--
-- Name: AiPlaybookEntry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiPlaybookEntry" (
    id integer NOT NULL,
    topic text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    "createdBy" text,
    "updatedBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: AiPlaybookEntry_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiPlaybookEntry_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiPlaybookEntry_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiPlaybookEntry_id_seq" OWNED BY public."AiPlaybookEntry".id;

--
-- Name: AiPlaybookRevision; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiPlaybookRevision" (
    id integer NOT NULL,
    "entryId" integer NOT NULL,
    action text NOT NULL,
    before jsonb,
    after jsonb,
    by text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: AiPlaybookRevision_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiPlaybookRevision_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiPlaybookRevision_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiPlaybookRevision_id_seq" OWNED BY public."AiPlaybookRevision".id;

--
-- Name: AiReport; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiReport" (
    id integer NOT NULL,
    "userId" integer NOT NULL,
    name text NOT NULL,
    about text DEFAULT ''::text NOT NULL,
    spec jsonb NOT NULL,
    shared boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: AiReportForm; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiReportForm" (
    "reportId" integer NOT NULL,
    name text NOT NULL,
    size integer NOT NULL,
    data bytea NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    rev integer DEFAULT 0 NOT NULL
);

--
-- Name: AiReportFormVersion; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiReportFormVersion" (
    id integer NOT NULL,
    "reportId" integer NOT NULL,
    name text NOT NULL,
    size integer NOT NULL,
    data bytea NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    layout text DEFAULT ''::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: AiReportFormVersion_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiReportFormVersion_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiReportFormVersion_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiReportFormVersion_id_seq" OWNED BY public."AiReportFormVersion".id;

--
-- Name: AiReportVersion; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiReportVersion" (
    id integer NOT NULL,
    "reportId" integer NOT NULL,
    name text NOT NULL,
    about text DEFAULT ''::text NOT NULL,
    spec jsonb NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: AiReportVersion_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiReportVersion_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiReportVersion_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiReportVersion_id_seq" OWNED BY public."AiReportVersion".id;

--
-- Name: AiReport_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiReport_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiReport_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiReport_id_seq" OWNED BY public."AiReport".id;

--
-- Name: AiSettings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiSettings" (
    id integer DEFAULT 1 NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    "apiKeyEnc" text DEFAULT ''::text NOT NULL,
    "apiKeyHint" text DEFAULT ''::text NOT NULL,
    model text DEFAULT 'claude-opus-5-5'::text NOT NULL,
    "monthlyUsd" double precision DEFAULT 0 NOT NULL,
    "dbPassword" text DEFAULT ''::text NOT NULL,
    "updatedBy" text,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "actionsPaused" boolean DEFAULT false NOT NULL,
    "automationsPaused" boolean DEFAULT false NOT NULL,
    "tickSecretHash" text DEFAULT ''::text NOT NULL,
    "lastTickAt" timestamp(3) without time zone,
    effort text DEFAULT 'medium'::text NOT NULL,
    "autoModel" text DEFAULT 'claude-opus-5-5'::text NOT NULL,
    "autoEffort" text DEFAULT 'medium'::text NOT NULL,
    "dailyUsd" double precision DEFAULT 0 NOT NULL,
    "maxCalls" integer DEFAULT 14 NOT NULL,
    "autoFrom" text,
    "autoTo" text,
    "autoWeekdays" integer[] DEFAULT ARRAY[0, 1, 2, 3, 4, 5, 6],
    "reviewAt" text DEFAULT '07:30'::text NOT NULL,
    "reviewPaused" boolean DEFAULT false NOT NULL,
    "ideasWeekISO" text,
    "loopPaused" boolean DEFAULT true NOT NULL,
    "planAt" text DEFAULT '06:45'::text NOT NULL,
    "checkAt" text DEFAULT '12:30'::text NOT NULL,
    "guardAt" text DEFAULT '20:30'::text NOT NULL,
    "chatModel" text DEFAULT 'claude-opus-5-5'::text NOT NULL,
    "chatEffort" text DEFAULT 'medium'::text NOT NULL,
    "fileModel" text DEFAULT 'claude-opus-5-5'::text NOT NULL
);

--
-- Name: AiStore; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiStore" (
    id integer NOT NULL,
    name text NOT NULL,
    about text DEFAULT ''::text NOT NULL,
    columns jsonb NOT NULL,
    rules text DEFAULT ''::text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    "createdBy" text DEFAULT ''::text NOT NULL,
    "updatedBy" text DEFAULT ''::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: AiStoreRevision; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiStoreRevision" (
    id integer NOT NULL,
    "storeId" integer NOT NULL,
    "rowId" integer,
    action text NOT NULL,
    before jsonb,
    after jsonb,
    by text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: AiStoreRevision_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiStoreRevision_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiStoreRevision_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiStoreRevision_id_seq" OWNED BY public."AiStoreRevision".id;

--
-- Name: AiStoreRow; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiStoreRow" (
    id integer NOT NULL,
    "storeId" integer NOT NULL,
    data jsonb NOT NULL,
    "createdBy" text DEFAULT ''::text NOT NULL,
    "updatedBy" text DEFAULT ''::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: AiStoreRow_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiStoreRow_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiStoreRow_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiStoreRow_id_seq" OWNED BY public."AiStoreRow".id;

--
-- Name: AiStore_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiStore_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiStore_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiStore_id_seq" OWNED BY public."AiStore".id;

--
-- Name: AiUsage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiUsage" (
    id integer NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "userId" integer,
    "conversationId" integer,
    model text NOT NULL,
    question text NOT NULL,
    calls integer DEFAULT 0 NOT NULL,
    queries integer DEFAULT 0 NOT NULL,
    "inputTokens" integer DEFAULT 0 NOT NULL,
    "outputTokens" integer DEFAULT 0 NOT NULL,
    "cacheReadTokens" integer DEFAULT 0 NOT NULL,
    "cacheWriteTokens" integer DEFAULT 0 NOT NULL,
    "costUsd" double precision DEFAULT 0 NOT NULL,
    error text,
    "finishedAt" timestamp(3) without time zone,
    "firstTokenMs" integer,
    "totalMs" integer
);

--
-- Name: AiUsage_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AiUsage_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AiUsage_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AiUsage_id_seq" OWNED BY public."AiUsage".id;

--
-- Name: AppEvent; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AppEvent" (
    id integer NOT NULL,
    type text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "actorId" integer,
    "actorName" text NOT NULL,
    subject text,
    summary text NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL
);

--
-- Name: AppEvent_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AppEvent_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AppEvent_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AppEvent_id_seq" OWNED BY public."AppEvent".id;

--
-- Name: AuditLog; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AuditLog" (
    id integer NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "table" text NOT NULL,
    "rowId" text NOT NULL,
    action text NOT NULL,
    "actorId" integer,
    "actorName" text,
    via text,
    subject text,
    changed text[] DEFAULT ARRAY[]::text[],
    before jsonb,
    after jsonb
);

--
-- Name: AuditLog_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AuditLog_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AuditLog_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AuditLog_id_seq" OWNED BY public."AuditLog".id;

--
-- Name: Automation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Automation" (
    id integer NOT NULL,
    "ownerId" integer NOT NULL,
    name text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    trigger text NOT NULL,
    times text[] DEFAULT ARRAY[]::text[],
    days text DEFAULT 'working'::text NOT NULL,
    weekdays integer[] DEFAULT ARRAY[]::integer[],
    "conditionSql" text,
    "checkEveryMin" integer DEFAULT 30 NOT NULL,
    "activeFrom" text,
    "activeTo" text,
    action text NOT NULL,
    message text,
    prompt text,
    "recipientIds" integer[] DEFAULT ARRAY[]::integer[],
    "lastKeys" text[] DEFAULT ARRAY[]::text[],
    "nextRunAt" timestamp(3) without time zone,
    "lastRunAt" timestamp(3) without time zone,
    "lastCheckAt" timestamp(3) without time zone,
    "lastStatus" text,
    "lastNote" text,
    failures integer DEFAULT 0 NOT NULL,
    "lockedUntil" timestamp(3) without time zone,
    "deletedAt" timestamp(3) without time zone,
    "createdBy" text,
    "updatedBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "eventTypes" text[] DEFAULT ARRAY[]::text[],
    "eventActorIds" integer[] DEFAULT ARRAY[]::integer[],
    "eventMatch" text,
    "taskDueDays" integer DEFAULT 1 NOT NULL,
    "taskUrgent" boolean DEFAULT false NOT NULL,
    "escalateAfterMin" integer,
    "keySeenAt" jsonb DEFAULT '{}'::jsonb NOT NULL,
    "escalatedKeys" text[] DEFAULT ARRAY[]::text[]
);

--
-- Name: AutomationIdea; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AutomationIdea" (
    id integer NOT NULL,
    title text NOT NULL,
    "desc" text NOT NULL,
    why text NOT NULL,
    "group" text NOT NULL,
    config jsonb NOT NULL,
    "dismissedBy" integer[] DEFAULT ARRAY[]::integer[],
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: AutomationIdea_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AutomationIdea_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AutomationIdea_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AutomationIdea_id_seq" OWNED BY public."AutomationIdea".id;

--
-- Name: AutomationRun; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AutomationRun" (
    id integer NOT NULL,
    "automationId" integer NOT NULL,
    cause text NOT NULL,
    "startedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "finishedAt" timestamp(3) without time zone,
    status text DEFAULT 'running'::text NOT NULL,
    summary text,
    error text,
    "costUsd" double precision DEFAULT 0 NOT NULL,
    "inboxIds" integer[] DEFAULT ARRAY[]::integer[],
    "actionIds" integer[] DEFAULT ARRAY[]::integer[]
);

--
-- Name: AutomationRun_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AutomationRun_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AutomationRun_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AutomationRun_id_seq" OWNED BY public."AutomationRun".id;

--
-- Name: Automation_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."Automation_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: Automation_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."Automation_id_seq" OWNED BY public."Automation".id;

--
-- Name: CenterStdTime; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CenterStdTime" (
    id integer NOT NULL,
    kva integer NOT NULL,
    item text NOT NULL,
    center text NOT NULL,
    "hoursPerPc" double precision NOT NULL,
    "setBy" text,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: CenterStdTime_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."CenterStdTime_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: CenterStdTime_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."CenterStdTime_id_seq" OWNED BY public."CenterStdTime".id;

--
-- Name: ChatGroup; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ChatGroup" (
    id integer NOT NULL,
    name text NOT NULL,
    "createdBy" integer NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: ChatGroupMember; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ChatGroupMember" (
    id integer NOT NULL,
    "groupId" integer NOT NULL,
    "userId" integer NOT NULL,
    "lastReadId" integer DEFAULT 0 NOT NULL,
    "joinedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: ChatGroupMember_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ChatGroupMember_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ChatGroupMember_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ChatGroupMember_id_seq" OWNED BY public."ChatGroupMember".id;

--
-- Name: ChatGroup_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ChatGroup_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ChatGroup_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ChatGroup_id_seq" OWNED BY public."ChatGroup".id;

--
-- Name: ChatMessage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ChatMessage" (
    id integer NOT NULL,
    "fromId" integer NOT NULL,
    "toId" integer,
    body text NOT NULL,
    "readAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    mo text,
    attachments text,
    "hiddenForFrom" boolean DEFAULT false NOT NULL,
    "hiddenForTo" boolean DEFAULT false NOT NULL,
    "groupId" integer,
    "pinnedAt" timestamp(3) without time zone,
    "pinnedBy" integer,
    "replyToId" integer
);

--
-- Name: ChatMessageHide; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ChatMessageHide" (
    id integer NOT NULL,
    "messageId" integer NOT NULL,
    "userId" integer NOT NULL
);

--
-- Name: ChatMessageHide_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ChatMessageHide_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ChatMessageHide_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ChatMessageHide_id_seq" OWNED BY public."ChatMessageHide".id;

--
-- Name: ChatMessage_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ChatMessage_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ChatMessage_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ChatMessage_id_seq" OWNED BY public."ChatMessage".id;

--
-- Name: ChatReaction; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ChatReaction" (
    id integer NOT NULL,
    "messageId" integer NOT NULL,
    "userId" integer NOT NULL,
    emoji text NOT NULL
);

--
-- Name: ChatReaction_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ChatReaction_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ChatReaction_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ChatReaction_id_seq" OWNED BY public."ChatReaction".id;

--
-- Name: CloseoutEntry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CloseoutEntry" (
    id integer NOT NULL,
    line text DEFAULT 'TR'::text NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    soi text,
    "fgCode" text NOT NULL,
    product text NOT NULL,
    "closeoutMo" text NOT NULL,
    qty double precision NOT NULL,
    status text DEFAULT 'MO to be close'::text NOT NULL,
    "doneAt" timestamp(3) without time zone,
    "recordedBy" text,
    source text DEFAULT 'manual'::text NOT NULL,
    "ledgerId" integer,
    "fgGuessed" boolean DEFAULT false NOT NULL,
    "splitFromId" integer,
    "skidOfId" integer,
    "orderMo" text,
    "orderItem" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: CloseoutEntry_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."CloseoutEntry_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: CloseoutEntry_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."CloseoutEntry_id_seq" OWNED BY public."CloseoutEntry".id;

--
-- Name: CloseoutNote; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CloseoutNote" (
    id integer NOT NULL,
    "entryId" integer NOT NULL,
    text text NOT NULL,
    "recordedBy" text,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    auto boolean DEFAULT false NOT NULL
);

--
-- Name: CloseoutNote_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."CloseoutNote_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: CloseoutNote_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."CloseoutNote_id_seq" OWNED BY public."CloseoutNote".id;

--
-- Name: ConsumableCatalogueChange; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ConsumableCatalogueChange" (
    id integer NOT NULL,
    "itemId" integer NOT NULL,
    entity text NOT NULL,
    "entityId" integer NOT NULL,
    action text NOT NULL,
    before jsonb,
    after jsonb,
    "byId" integer,
    by text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: ConsumableCatalogueChange_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ConsumableCatalogueChange_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ConsumableCatalogueChange_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ConsumableCatalogueChange_id_seq" OWNED BY public."ConsumableCatalogueChange".id;

--
-- Name: ConsumableHeadcount; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ConsumableHeadcount" (
    month text NOT NULL,
    department text NOT NULL,
    workers integer NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: ConsumableIssue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ConsumableIssue" (
    id integer NOT NULL,
    item text NOT NULL,
    qty numeric(14,3) NOT NULL,
    department text NOT NULL,
    "workerId" integer,
    notes text,
    "issuedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "recordedById" integer,
    "recordedBy" text NOT NULL,
    "editedAt" timestamp(3) without time zone,
    "editedBy" text,
    "deletedAt" timestamp(3) without time zone,
    "deletedBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "itemId" integer,
    "overLimit" boolean DEFAULT false NOT NULL,
    "overLimitNote" text,
    "overLimitReason" text,
    "recipientCount" integer DEFAULT 1 NOT NULL,
    "recipientScope" text DEFAULT 'worker'::text NOT NULL,
    source text DEFAULT 'app'::text NOT NULL,
    "deliveryRef" text,
    "deliveryRecipient" text,
    CONSTRAINT "ConsumableIssue_qty_positive" CHECK ((qty > (0)::numeric)),
    CONSTRAINT "ConsumableIssue_recipients_check" CHECK (((("recipientScope" = 'worker'::text) AND ("workerId" IS NOT NULL) AND ("recipientCount" = 1)) OR (("recipientScope" = ANY (ARRAY['workers'::text, 'department'::text])) AND ("recipientCount" >= 0))))
);

--
-- Name: ConsumableIssueRecipient; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ConsumableIssueRecipient" (
    "issueId" integer NOT NULL,
    "workerId" integer NOT NULL
);

--
-- Name: ConsumableIssueRevision; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ConsumableIssueRevision" (
    id integer NOT NULL,
    "issueId" integer NOT NULL,
    action text NOT NULL,
    before jsonb NOT NULL,
    "byId" integer,
    by text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    after jsonb
);

--
-- Name: ConsumableIssueRevision_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ConsumableIssueRevision_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ConsumableIssueRevision_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ConsumableIssueRevision_id_seq" OWNED BY public."ConsumableIssueRevision".id;

--
-- Name: ConsumableIssue_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ConsumableIssue_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ConsumableIssue_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ConsumableIssue_id_seq" OWNED BY public."ConsumableIssue".id;

--
-- Name: ConsumableItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ConsumableItem" (
    id integer NOT NULL,
    code text,
    name text NOT NULL,
    uom text DEFAULT 'PC'::text NOT NULL,
    remark text,
    active boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: ConsumableItem_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ConsumableItem_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ConsumableItem_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ConsumableItem_id_seq" OWNED BY public."ConsumableItem".id;

--
-- Name: ConsumableLimit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ConsumableLimit" (
    id integer NOT NULL,
    "itemId" integer NOT NULL,
    departments text NOT NULL,
    basis text DEFAULT 'pool'::text NOT NULL,
    period text DEFAULT 'week'::text NOT NULL,
    qty numeric(14,3) NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    CONSTRAINT "ConsumableLimit_basis_check" CHECK ((basis = ANY (ARRAY['pool'::text, 'each'::text, 'person'::text]))),
    CONSTRAINT "ConsumableLimit_departments_nonempty" CHECK ((btrim(departments) <> ''::text)),
    CONSTRAINT "ConsumableLimit_period_check" CHECK ((period = ANY (ARRAY['month'::text, 'bimonth'::text, 'quarter'::text, 'fourmonth'::text, 'halfyear'::text, 'year'::text]))),
    CONSTRAINT "ConsumableLimit_qty_positive" CHECK ((qty > (0)::numeric))
);

--
-- Name: ConsumableLimit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ConsumableLimit_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ConsumableLimit_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ConsumableLimit_id_seq" OWNED BY public."ConsumableLimit".id;

--
-- Name: DashboardLayout; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."DashboardLayout" (
    page text NOT NULL,
    spec jsonb NOT NULL,
    "updatedBy" text DEFAULT ''::text NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: DeptDayHours; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."DeptDayHours" (
    id integer NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    dept text NOT NULL,
    hours double precision NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    people integer,
    "hoursEach" double precision,
    source text DEFAULT 'roster'::text NOT NULL,
    "recordedBy" text
);

--
-- Name: DeptDayHours_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."DeptDayHours_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: DeptDayHours_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."DeptDayHours_id_seq" OWNED BY public."DeptDayHours".id;

--
-- Name: FloorLayout; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."FloorLayout" (
    id integer NOT NULL,
    dept text NOT NULL,
    data jsonb NOT NULL,
    "updatedBy" text,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: FloorLayout_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."FloorLayout_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: FloorLayout_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."FloorLayout_id_seq" OWNED BY public."FloorLayout".id;

--
-- Name: FloorReminder; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."FloorReminder" (
    id integer NOT NULL,
    line text NOT NULL,
    "fromDept" text NOT NULL,
    "toDept" text NOT NULL,
    bom text NOT NULL,
    mo text,
    item text NOT NULL,
    qty integer NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    "baseDone" double precision DEFAULT 0 NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    "createdById" integer,
    "createdByName" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "closedAt" timestamp(3) without time zone,
    "closedByName" text,
    "closeNote" text DEFAULT ''::text NOT NULL
);

--
-- Name: FloorReminder_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."FloorReminder_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: FloorReminder_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."FloorReminder_id_seq" OWNED BY public."FloorReminder".id;

--
-- Name: HandoverEntry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."HandoverEntry" (
    id integer NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    dept text NOT NULL,
    bom text NOT NULL,
    "bomRaw" text,
    mo text,
    item text NOT NULL,
    qty double precision NOT NULL,
    "planNo" integer NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    note text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "createdBy" text,
    "machineId" integer,
    shift text
);

--
-- Name: HandoverEntry_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."HandoverEntry_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: HandoverEntry_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."HandoverEntry_id_seq" OWNED BY public."HandoverEntry".id;

--
-- Name: Holiday; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Holiday" (
    id integer NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    name text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: Holiday_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."Holiday_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: Holiday_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."Holiday_id_seq" OWNED BY public."Holiday".id;

--
-- Name: KpiSnapshot; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."KpiSnapshot" (
    id integer NOT NULL,
    date date NOT NULL,
    data jsonb NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: KpiSnapshot_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."KpiSnapshot_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: KpiSnapshot_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."KpiSnapshot_id_seq" OWNED BY public."KpiSnapshot".id;

--
-- Name: LoginFailure; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."LoginFailure" (
    id integer NOT NULL,
    email text NOT NULL,
    ip text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: LoginFailure_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."LoginFailure_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: LoginFailure_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."LoginFailure_id_seq" OWNED BY public."LoginFailure".id;

--
-- Name: LvStdTime; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."LvStdTime" (
    id integer NOT NULL,
    fg text NOT NULL,
    description text,
    kind text DEFAULT 'USS'::text NOT NULL,
    "cutH" double precision NOT NULL,
    "bendH" double precision NOT NULL,
    "weldH" double precision NOT NULL,
    "shbH" double precision NOT NULL,
    "paintH" double precision NOT NULL,
    "totalH" double precision,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: LvStdTime_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."LvStdTime_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: LvStdTime_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."LvStdTime_id_seq" OWNED BY public."LvStdTime".id;

--
-- Name: Machine; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Machine" (
    id integer NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    dept text NOT NULL,
    center text DEFAULT ''::text NOT NULL,
    "hoursPerDay" double precision,
    active boolean DEFAULT true NOT NULL,
    "sortOrder" integer DEFAULT 0 NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: MachineDowntime; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MachineDowntime" (
    id integer NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    "machineId" integer,
    hours double precision NOT NULL,
    reason text,
    "recordedBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "reasonCode" text,
    "customName" text,
    "customDept" text,
    "customCentre" text,
    "startTime" character varying(5),
    "endTime" character varying(5),
    "endsNextDay" boolean DEFAULT false NOT NULL,
    "isOpen" boolean DEFAULT false NOT NULL,
    "endDate" date,
    CONSTRAINT "MachineDowntime_clock_check" CHECK ((("isOpen" AND (hours = (0)::double precision) AND ("startTime" IS NOT NULL) AND (("startTime")::text ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text) AND ("endTime" IS NULL) AND ("endDate" IS NULL) AND (NOT "endsNextDay")) OR ((NOT "isOpen") AND ((("startTime" IS NULL) AND ("endTime" IS NULL) AND ("endDate" IS NULL) AND (NOT "endsNextDay")) OR (("startTime" IS NOT NULL) AND ("endTime" IS NOT NULL) AND (("startTime")::text ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text) AND (("endTime")::text ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text) AND (("endDate" IS NULL) OR ("endDate" >= (date)::date))))))),
    CONSTRAINT "MachineDowntime_equipment_check" CHECK (((("machineId" IS NOT NULL) AND ("customName" IS NULL) AND ("customDept" IS NULL) AND ("customCentre" IS NULL)) OR (("machineId" IS NULL) AND (length(TRIM(BOTH FROM "customName")) > 0) AND ("customName" IS NOT NULL) AND ("customDept" IS NOT NULL) AND ("customDept" = ANY (ARRAY['Cut'::text, 'Welding'::text, 'ShotBlast'::text, 'Painting'::text, 'Punching'::text, 'Bending'::text, 'WeldingLV'::text, 'PaintingLV'::text])))))
);

--
-- Name: MachineDowntime_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MachineDowntime_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MachineDowntime_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MachineDowntime_id_seq" OWNED BY public."MachineDowntime".id;

--
-- Name: MachineItemTime; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MachineItemTime" (
    id integer NOT NULL,
    "machineId" integer NOT NULL,
    item text NOT NULL,
    "hoursPerPc" double precision NOT NULL,
    "setBy" text,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: MachineItemTime_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MachineItemTime_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MachineItemTime_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MachineItemTime_id_seq" OWNED BY public."MachineItemTime".id;

--
-- Name: MachineRule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MachineRule" (
    id integer NOT NULL,
    "machineId" integer NOT NULL,
    effect text NOT NULL,
    item text,
    line text,
    "minThicknessMm" double precision,
    "maxThicknessMm" double precision,
    material text,
    "minKva" integer,
    "maxKva" integer,
    note text,
    active boolean DEFAULT true NOT NULL,
    "createdBy" text,
    "updatedBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: MachineRule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MachineRule_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MachineRule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MachineRule_id_seq" OWNED BY public."MachineRule".id;

--
-- Name: Machine_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."Machine_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: Machine_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."Machine_id_seq" OWNED BY public."Machine".id;

--
-- Name: ManualJob; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ManualJob" (
    id integer NOT NULL,
    dept text NOT NULL,
    title text NOT NULL,
    bom text DEFAULT ''::text NOT NULL,
    item text DEFAULT ''::text NOT NULL,
    qty double precision NOT NULL,
    "doneQty" double precision DEFAULT 0 NOT NULL,
    material text DEFAULT ''::text NOT NULL,
    "thicknessMm" double precision,
    "sheetSize" text DEFAULT ''::text NOT NULL,
    sheets double precision,
    note text,
    "machineId" integer,
    "createdBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "doneAt" timestamp(3) without time zone,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "bySheet" boolean DEFAULT false NOT NULL
);

--
-- Name: ManualJobPart; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ManualJobPart" (
    id integer NOT NULL,
    "jobId" integer NOT NULL,
    bom text DEFAULT ''::text NOT NULL,
    item text DEFAULT ''::text NOT NULL,
    part text NOT NULL,
    pcs integer
);

--
-- Name: ManualJobPart_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ManualJobPart_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ManualJobPart_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ManualJobPart_id_seq" OWNED BY public."ManualJobPart".id;

--
-- Name: ManualJob_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ManualJob_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ManualJob_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ManualJob_id_seq" OWNED BY public."ManualJob".id;

--
-- Name: MasterOrder; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MasterOrder" (
    id integer NOT NULL,
    mo text NOT NULL,
    soi text,
    urgent boolean DEFAULT false NOT NULL,
    customer text,
    "fgCode" text,
    bom text NOT NULL,
    kva text,
    rating text,
    "secItem" text,
    "planQty" double precision DEFAULT 0 NOT NULL,
    "colorRal" text,
    remarks text,
    source text,
    status text DEFAULT 'open'::text NOT NULL,
    "ospCF" double precision DEFAULT 0 NOT NULL,
    "ospTC" double precision DEFAULT 0 NOT NULL,
    "ospTN" double precision DEFAULT 0 NOT NULL,
    "ospCB" double precision DEFAULT 0 NOT NULL,
    "excludedItems" text,
    "closedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    priority boolean DEFAULT false NOT NULL,
    months text DEFAULT ''::text NOT NULL,
    fins text,
    "crcSize" text,
    sfm text,
    line text DEFAULT 'TR'::text NOT NULL,
    product text,
    "ospEncloser" double precision DEFAULT 0 NOT NULL,
    "materialsRemarks" text,
    "holdAt" timestamp(3) without time zone,
    "holdNote" text,
    "holdBy" text,
    "includedItems" text,
    "pendingPlanQty" double precision,
    "pendingQtyMonth" text,
    "pendingQtyAt" timestamp(3) without time zone,
    family text DEFAULT ''::text NOT NULL,
    "autoCloseOff" boolean DEFAULT false NOT NULL,
    "autoClosedAt" timestamp(3) without time zone,
    "mbKind" text,
    "sheetMonth" text,
    "sheetRow" integer
);

--
-- Name: MasterOrder_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MasterOrder_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MasterOrder_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MasterOrder_id_seq" OWNED BY public."MasterOrder".id;

--
-- Name: MaterialImport; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MaterialImport" (
    id integer NOT NULL,
    line text NOT NULL,
    "fileName" text NOT NULL,
    type text DEFAULT ''::text NOT NULL,
    size integer DEFAULT 0 NOT NULL,
    sha256 text NOT NULL,
    data bytea,
    sheet text DEFAULT ''::text NOT NULL,
    prune boolean DEFAULT false NOT NULL,
    added integer DEFAULT 0 NOT NULL,
    updated integer DEFAULT 0 NOT NULL,
    unchanged integer DEFAULT 0 NOT NULL,
    removed integer DEFAULT 0 NOT NULL,
    "byId" integer,
    by text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: MaterialImport_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MaterialImport_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MaterialImport_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MaterialImport_id_seq" OWNED BY public."MaterialImport".id;

--
-- Name: MaterialRevision; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MaterialRevision" (
    id integer NOT NULL,
    "importId" integer,
    "usageId" integer NOT NULL,
    line text NOT NULL,
    action text NOT NULL,
    label text NOT NULL,
    before jsonb,
    after jsonb,
    "byId" integer,
    by text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: MaterialRevision_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MaterialRevision_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MaterialRevision_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MaterialRevision_id_seq" OWNED BY public."MaterialRevision".id;

--
-- Name: MaterialUsage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MaterialUsage" (
    id integer NOT NULL,
    bom text NOT NULL,
    mo text DEFAULT ''::text NOT NULL,
    material text NOT NULL,
    "thicknessMm" double precision NOT NULL,
    "sheetSize" text NOT NULL,
    "sheetsPerUnit" double precision NOT NULL,
    "sheetsUsed" double precision,
    note text,
    "recordedBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    month text DEFAULT ''::text NOT NULL,
    units double precision DEFAULT 0 NOT NULL,
    "producedQty" double precision,
    "partCode" text DEFAULT ''::text NOT NULL,
    "partName" text DEFAULT ''::text NOT NULL,
    "materialCode" text DEFAULT ''::text NOT NULL,
    "actualPerUnit" double precision,
    "actualPerUnitManual" boolean DEFAULT false NOT NULL,
    line text DEFAULT 'TR'::text NOT NULL,
    "sortOrder" integer DEFAULT 0 NOT NULL,
    soi text DEFAULT ''::text NOT NULL,
    "weightKg" double precision,
    utilization double precision,
    mtr text DEFAULT ''::text NOT NULL,
    "parentMo" text DEFAULT ''::text NOT NULL,
    "parentMoAt" timestamp(3) without time zone,
    batch text DEFAULT ''::text NOT NULL
);

--
-- Name: MaterialUsage_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MaterialUsage_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MaterialUsage_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MaterialUsage_id_seq" OWNED BY public."MaterialUsage".id;

--
-- Name: MoMaterialBom; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MoMaterialBom" (
    id integer NOT NULL,
    mo text NOT NULL,
    item text NOT NULL,
    bom text DEFAULT ''::text NOT NULL,
    "setAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "setBy" text DEFAULT ''::text NOT NULL
);

--
-- Name: MoMaterialBomLine; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MoMaterialBomLine" (
    id integer NOT NULL,
    "bomId" integer NOT NULL,
    code text NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    uom text DEFAULT ''::text NOT NULL,
    "perUnit" double precision NOT NULL,
    "sortOrder" integer DEFAULT 0 NOT NULL
);

--
-- Name: MoMaterialBomLine_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MoMaterialBomLine_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MoMaterialBomLine_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MoMaterialBomLine_id_seq" OWNED BY public."MoMaterialBomLine".id;

--
-- Name: MoMaterialBom_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MoMaterialBom_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MoMaterialBom_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MoMaterialBom_id_seq" OWNED BY public."MoMaterialBom".id;

--
-- Name: MoMaterialEntry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MoMaterialEntry" (
    id integer NOT NULL,
    mo text NOT NULL,
    item text NOT NULL,
    bom text DEFAULT ''::text NOT NULL,
    units double precision NOT NULL,
    mode text DEFAULT 'unit'::text NOT NULL,
    "batchId" text DEFAULT ''::text NOT NULL,
    note text,
    "byId" integer,
    by text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "voidedAt" timestamp(3) without time zone,
    "voidedBy" text,
    source text DEFAULT 'typed'::text NOT NULL,
    "closedMo" text
);

--
-- Name: MoMaterialEntryLine; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MoMaterialEntryLine" (
    id integer NOT NULL,
    "entryId" integer NOT NULL,
    code text NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    "bomPerUnit" double precision DEFAULT 0 NOT NULL,
    actual double precision NOT NULL
);

--
-- Name: MoMaterialEntryLine_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MoMaterialEntryLine_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MoMaterialEntryLine_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MoMaterialEntryLine_id_seq" OWNED BY public."MoMaterialEntryLine".id;

--
-- Name: MoMaterialEntry_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MoMaterialEntry_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MoMaterialEntry_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MoMaterialEntry_id_seq" OWNED BY public."MoMaterialEntry".id;

--
-- Name: MoMaterialSpec; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MoMaterialSpec" (
    id integer NOT NULL,
    mo text NOT NULL,
    item text NOT NULL,
    code text NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    "bomPerUnit" double precision DEFAULT 0 NOT NULL,
    "perUnit" double precision NOT NULL,
    "byId" integer,
    by text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: MoMaterialSpec_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MoMaterialSpec_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MoMaterialSpec_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MoMaterialSpec_id_seq" OWNED BY public."MoMaterialSpec".id;

--
-- Name: NestRun; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."NestRun" (
    id integer NOT NULL,
    dept text DEFAULT 'Cut'::text NOT NULL,
    material text NOT NULL,
    "thicknessMm" double precision NOT NULL,
    "sheetSize" text DEFAULT ''::text NOT NULL,
    sheets integer NOT NULL,
    "sheetsDone" integer DEFAULT 0 NOT NULL,
    note text,
    "createdBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "doneAt" timestamp(3) without time zone,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    identical boolean DEFAULT true NOT NULL,
    "sheetMinutes" double precision[] DEFAULT ARRAY[]::double precision[]
);

--
-- Name: NestRunPart; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."NestRunPart" (
    id integer NOT NULL,
    "runId" integer NOT NULL,
    bom text NOT NULL,
    mo text NOT NULL,
    item text NOT NULL,
    pcs integer NOT NULL,
    "donePcs" integer DEFAULT 0 NOT NULL,
    "consumedPcs" integer DEFAULT 0 NOT NULL,
    replaces text DEFAULT ''::text NOT NULL
);

--
-- Name: NestRunPart_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."NestRunPart_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: NestRunPart_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."NestRunPart_id_seq" OWNED BY public."NestRunPart".id;

--
-- Name: NestRun_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."NestRun_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: NestRun_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."NestRun_id_seq" OWNED BY public."NestRun".id;

--
-- Name: PhysicalStock; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PhysicalStock" (
    id integer NOT NULL,
    code text NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    uom text DEFAULT ''::text NOT NULL,
    physical double precision DEFAULT 0 NOT NULL,
    system double precision DEFAULT 0 NOT NULL,
    "sortOrder" integer DEFAULT 0 NOT NULL,
    note text,
    "updatedBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: PhysicalStock_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."PhysicalStock_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: PhysicalStock_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."PhysicalStock_id_seq" OWNED BY public."PhysicalStock".id;

--
-- Name: Plan; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Plan" (
    "planNo" integer NOT NULL,
    "startDate" timestamp(3) without time zone NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: PlanOrder; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PlanOrder" (
    id integer NOT NULL,
    "planNo" integer NOT NULL,
    bom text NOT NULL,
    soi text,
    mo text NOT NULL,
    description text,
    item text NOT NULL,
    "requiredQty" double precision DEFAULT 0 NOT NULL,
    "plannerBalance" double precision,
    "targetQty" double precision DEFAULT 0 NOT NULL,
    remark text
);

--
-- Name: PlanOrder_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."PlanOrder_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: PlanOrder_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."PlanOrder_id_seq" OWNED BY public."PlanOrder".id;

--
-- Name: PlanSchedule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PlanSchedule" (
    id integer NOT NULL,
    "planNo" integer NOT NULL,
    bom text NOT NULL,
    soi text,
    mo text NOT NULL,
    description text,
    item text NOT NULL,
    "ovenDate" timestamp(3) without time zone NOT NULL,
    qty double precision DEFAULT 0 NOT NULL
);

--
-- Name: PlanSchedule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."PlanSchedule_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: PlanSchedule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."PlanSchedule_id_seq" OWNED BY public."PlanSchedule".id;

--
-- Name: PowderScrap; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PowderScrap" (
    id integer NOT NULL,
    day date NOT NULL,
    department text NOT NULL,
    kg numeric(12,3) NOT NULL,
    notes text,
    "recordedById" integer,
    "recordedBy" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "editedAt" timestamp(3) without time zone,
    "editedBy" text,
    "deletedAt" timestamp(3) without time zone,
    "deletedBy" text,
    CONSTRAINT "PowderScrap_department_check" CHECK ((department = ANY (ARRAY['PaintingTX'::text, 'PaintingLV'::text]))),
    CONSTRAINT "PowderScrap_kg_positive" CHECK ((kg > (0)::numeric))
);

--
-- Name: PowderScrapRevision; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PowderScrapRevision" (
    id integer NOT NULL,
    "scrapId" integer NOT NULL,
    action text NOT NULL,
    before jsonb NOT NULL,
    after jsonb,
    "byId" integer,
    by text NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: PowderScrapRevision_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."PowderScrapRevision_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: PowderScrapRevision_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."PowderScrapRevision_id_seq" OWNED BY public."PowderScrapRevision".id;

--
-- Name: PowderScrap_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."PowderScrap_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: PowderScrap_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."PowderScrap_id_seq" OWNED BY public."PowderScrap".id;

--
-- Name: PushKeys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PushKeys" (
    id integer DEFAULT 1 NOT NULL,
    "publicKey" text NOT NULL,
    "privateKeyEnc" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: PushSubscription; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PushSubscription" (
    id integer NOT NULL,
    "userId" integer NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    "userAgent" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "lastOkAt" timestamp(3) without time zone,
    failures integer DEFAULT 0 NOT NULL
);

--
-- Name: PushSubscription_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."PushSubscription_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: PushSubscription_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."PushSubscription_id_seq" OWNED BY public."PushSubscription".id;

--
-- Name: QueueNote; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."QueueNote" (
    id integer NOT NULL,
    bom text NOT NULL,
    mo text,
    item text NOT NULL,
    dept text NOT NULL,
    text text NOT NULL,
    photos text,
    status text DEFAULT 'open'::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: QueueNote_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."QueueNote_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: QueueNote_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."QueueNote_id_seq" OWNED BY public."QueueNote".id;

--
-- Name: ReturnEntry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ReturnEntry" (
    id integer NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    "fromDept" text NOT NULL,
    "toDept" text NOT NULL,
    bom text NOT NULL,
    mo text,
    item text NOT NULL,
    qty double precision NOT NULL,
    reason text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    "handoverId" integer,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: ReturnEntry_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ReturnEntry_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ReturnEntry_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ReturnEntry_id_seq" OWNED BY public."ReturnEntry".id;

--
-- Name: RunOrderEntry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RunOrderEntry" (
    id integer NOT NULL,
    rank integer NOT NULL,
    mo text NOT NULL,
    item text NOT NULL,
    "batchQty" double precision,
    "batchNo" integer,
    "appliedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "appliedBy" text
);

--
-- Name: RunOrderEntry_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."RunOrderEntry_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: RunOrderEntry_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."RunOrderEntry_id_seq" OWNED BY public."RunOrderEntry".id;

--
-- Name: Session; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Session" (
    id text NOT NULL,
    "userId" integer NOT NULL,
    "expiresAt" timestamp(3) without time zone NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: Settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Settings" (
    id integer DEFAULT 1 NOT NULL,
    "leadCut" integer DEFAULT 4 NOT NULL,
    "leadWeld" integer DEFAULT 1 NOT NULL,
    "capacityPerItem" integer DEFAULT 27 NOT NULL,
    "dailyTarget" integer DEFAULT 27 NOT NULL,
    "shiftShortH" double precision DEFAULT 8 NOT NULL,
    "shiftLongH" double precision DEFAULT 8 NOT NULL,
    "overtimeH" double precision DEFAULT 3 NOT NULL,
    "machinePlanning" boolean DEFAULT false NOT NULL,
    "nightOvertimeH" double precision DEFAULT 3 NOT NULL,
    "aiRing" text,
    "aiRingLook" text,
    "nightRecordUntil" text DEFAULT '10:00'::text NOT NULL,
    "recordWindows" jsonb,
    "aiHeadTools" text
);

--
-- Name: SheetCutLog; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SheetCutLog" (
    id integer NOT NULL,
    at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    dept text NOT NULL,
    bom text NOT NULL,
    mo text NOT NULL,
    item text NOT NULL,
    sheet text NOT NULL,
    "thicknessMm" double precision,
    "machineId" integer,
    qty double precision NOT NULL,
    "createdBy" text
);

--
-- Name: SheetCutLog_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."SheetCutLog_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: SheetCutLog_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."SheetCutLog_id_seq" OWNED BY public."SheetCutLog".id;

--
-- Name: ShiftEntry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ShiftEntry" (
    id integer NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    dept text NOT NULL,
    "workerId" integer NOT NULL,
    present boolean DEFAULT true NOT NULL,
    shift text DEFAULT 'S9'::text NOT NULL,
    "overtimeH" double precision DEFAULT 0 NOT NULL,
    "machineId" integer,
    note text,
    "recordedBy" text,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    center text
);

--
-- Name: ShiftEntry_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."ShiftEntry_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: ShiftEntry_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."ShiftEntry_id_seq" OWNED BY public."ShiftEntry".id;

--
-- Name: SimScenario; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SimScenario" (
    id integer NOT NULL,
    name text NOT NULL,
    data jsonb NOT NULL,
    "savedBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: SimScenario_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."SimScenario_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: SimScenario_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."SimScenario_id_seq" OWNED BY public."SimScenario".id;

--
-- Name: StageCapacity; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."StageCapacity" (
    id integer NOT NULL,
    dept text NOT NULL,
    "mhPerDay" double precision NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: StageCapacity_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."StageCapacity_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: StageCapacity_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."StageCapacity_id_seq" OWNED BY public."StageCapacity".id;

--
-- Name: StdFgMap; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."StdFgMap" (
    id integer NOT NULL,
    fg text NOT NULL,
    kva integer NOT NULL
);

--
-- Name: StdFgMap_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."StdFgMap_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: StdFgMap_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."StdFgMap_id_seq" OWNED BY public."StdFgMap".id;

--
-- Name: StdTime; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."StdTime" (
    id integer NOT NULL,
    kva integer NOT NULL,
    "cutMh" double precision NOT NULL,
    "weldMh" double precision NOT NULL,
    "shbMh" double precision NOT NULL,
    "paintMh" double precision NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: StdTime_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."StdTime_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: StdTime_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."StdTime_id_seq" OWNED BY public."StdTime".id;

--
-- Name: Task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Task" (
    id integer NOT NULL,
    "batchId" text,
    title text NOT NULL,
    details text DEFAULT ''::text NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    priority text DEFAULT 'normal'::text NOT NULL,
    "dueDate" date,
    mo text,
    shared boolean DEFAULT false NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    "createdById" integer,
    "createdByName" text NOT NULL,
    via text DEFAULT 'app'::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "activityAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "submittedAt" timestamp(3) without time zone,
    "closedAt" timestamp(3) without time zone,
    "overdueSentAt" timestamp(3) without time zone,
    "dueSoonSentAt" timestamp(3) without time zone,
    "escalatedAt" timestamp(3) without time zone,
    checklist jsonb DEFAULT '[]'::jsonb NOT NULL,
    "repeatId" integer,
    CONSTRAINT "Task_priority_check" CHECK ((priority = ANY (ARRAY['normal'::text, 'urgent'::text]))),
    CONSTRAINT "Task_status_check" CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'submitted'::text, 'returned'::text, 'done'::text, 'cancelled'::text])))
);

--
-- Name: TaskAssignee; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."TaskAssignee" (
    id integer NOT NULL,
    "taskId" integer NOT NULL,
    "userId" integer NOT NULL
);

--
-- Name: TaskAssignee_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."TaskAssignee_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: TaskAssignee_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."TaskAssignee_id_seq" OWNED BY public."TaskAssignee".id;

--
-- Name: TaskRepeat; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."TaskRepeat" (
    id integer NOT NULL,
    "ownerId" integer NOT NULL,
    title text NOT NULL,
    details text DEFAULT ''::text NOT NULL,
    checklist jsonb DEFAULT '[]'::jsonb NOT NULL,
    priority text DEFAULT 'normal'::text NOT NULL,
    people integer[] DEFAULT ARRAY[]::integer[],
    shared boolean DEFAULT false NOT NULL,
    mo text,
    every text NOT NULL,
    weekdays integer[] DEFAULT ARRAY[]::integer[],
    "monthDay" integer,
    "dueDays" integer DEFAULT 0 NOT NULL,
    "nextOn" date,
    enabled boolean DEFAULT true NOT NULL,
    "lastGivenOn" date,
    "lastError" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: TaskRepeat_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."TaskRepeat_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: TaskRepeat_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."TaskRepeat_id_seq" OWNED BY public."TaskRepeat".id;

--
-- Name: TaskTemplate; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."TaskTemplate" (
    id integer NOT NULL,
    "ownerId" integer NOT NULL,
    name text NOT NULL,
    title text NOT NULL,
    details text DEFAULT ''::text NOT NULL,
    checklist jsonb DEFAULT '[]'::jsonb NOT NULL,
    priority text DEFAULT 'normal'::text NOT NULL,
    people integer[] DEFAULT ARRAY[]::integer[],
    shared boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: TaskTemplate_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."TaskTemplate_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: TaskTemplate_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."TaskTemplate_id_seq" OWNED BY public."TaskTemplate".id;

--
-- Name: TaskUpdate; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."TaskUpdate" (
    id integer NOT NULL,
    "taskId" integer NOT NULL,
    "authorId" integer,
    "authorName" text NOT NULL,
    kind text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    via text DEFAULT 'app'::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT "TaskUpdate_kind_check" CHECK ((kind = ANY (ARRAY['note'::text, 'start'::text, 'submit'::text, 'approve'::text, 'return'::text, 'cancel'::text, 'reopen'::text])))
);

--
-- Name: TaskUpdate_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."TaskUpdate_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: TaskUpdate_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."TaskUpdate_id_seq" OWNED BY public."TaskUpdate".id;

--
-- Name: Task_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."Task_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: Task_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."Task_id_seq" OWNED BY public."Task".id;

--
-- Name: User; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."User" (
    id integer NOT NULL,
    email text NOT NULL,
    name text NOT NULL,
    "passwordHash" text NOT NULL,
    "isAdmin" boolean DEFAULT false NOT NULL,
    perms text DEFAULT ''::text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "isOwner" boolean DEFAULT false NOT NULL,
    "hiddenTabs" text DEFAULT ''::text NOT NULL,
    "avatarUrl" text
);

--
-- Name: UserPref; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."UserPref" (
    id integer NOT NULL,
    "userId" integer NOT NULL,
    key text NOT NULL,
    value text DEFAULT ''::text NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

--
-- Name: UserPref_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."UserPref_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: UserPref_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."UserPref_id_seq" OWNED BY public."UserPref".id;

--
-- Name: User_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."User_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: User_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."User_id_seq" OWNED BY public."User".id;

--
-- Name: Worker; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Worker" (
    id integer NOT NULL,
    name text NOT NULL,
    depts text DEFAULT ''::text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "empId" text NOT NULL,
    "jobTitle" text,
    stamp text,
    "vacationUntil" timestamp(3) without time zone,
    "usualShift" text DEFAULT 'S9'::text NOT NULL
);

--
-- Name: Worker_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."Worker_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: Worker_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."Worker_id_seq" OWNED BY public."Worker".id;

--
-- Name: WorklistDateOverride; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."WorklistDateOverride" (
    id integer NOT NULL,
    bom text NOT NULL,
    mo text NOT NULL,
    item text NOT NULL,
    "origISO" text DEFAULT ''::text NOT NULL,
    "newDate" timestamp(3) without time zone NOT NULL,
    "createdBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    qty double precision,
    "baseDone" double precision DEFAULT 0 NOT NULL
);

--
-- Name: WorklistDateOverride_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."WorklistDateOverride_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: WorklistDateOverride_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."WorklistDateOverride_id_seq" OWNED BY public."WorklistDateOverride".id;

--
-- Name: WorklistLineHide; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."WorklistLineHide" (
    id integer NOT NULL,
    dept text NOT NULL,
    bom text NOT NULL,
    mo text NOT NULL,
    item text NOT NULL,
    "createdBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: WorklistLineHide_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."WorklistLineHide_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: WorklistLineHide_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."WorklistLineHide_id_seq" OWNED BY public."WorklistLineHide".id;

--
-- Name: WorklistMachine; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."WorklistMachine" (
    id integer NOT NULL,
    dept text NOT NULL,
    bom text NOT NULL,
    mo text NOT NULL,
    item text NOT NULL,
    "machineId" integer NOT NULL,
    rank integer DEFAULT 0 NOT NULL,
    "setBy" text,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    running boolean DEFAULT false NOT NULL,
    qty double precision,
    sheet text DEFAULT ''::text NOT NULL,
    "sheetDone" integer DEFAULT 0 NOT NULL
);

--
-- Name: WorklistMachine_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."WorklistMachine_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: WorklistMachine_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."WorklistMachine_id_seq" OWNED BY public."WorklistMachine".id;

--
-- Name: WorklistPush; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."WorklistPush" (
    id integer NOT NULL,
    dept text NOT NULL,
    bom text NOT NULL,
    mo text NOT NULL,
    item text NOT NULL,
    qty double precision NOT NULL,
    "createdBy" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "baseDone" double precision DEFAULT 0 NOT NULL
);

--
-- Name: WorklistPush_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."WorklistPush_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: WorklistPush_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."WorklistPush_id_seq" OWNED BY public."WorklistPush".id;

--
-- Name: AiAction id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiAction" ALTER COLUMN id SET DEFAULT nextval('public."AiAction_id_seq"'::regclass);

--
-- Name: AiCheck id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiCheck" ALTER COLUMN id SET DEFAULT nextval('public."AiCheck_id_seq"'::regclass);

--
-- Name: AiConversation id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiConversation" ALTER COLUMN id SET DEFAULT nextval('public."AiConversation_id_seq"'::regclass);

--
-- Name: AiFeedback id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiFeedback" ALTER COLUMN id SET DEFAULT nextval('public."AiFeedback_id_seq"'::regclass);

--
-- Name: AiFile id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiFile" ALTER COLUMN id SET DEFAULT nextval('public."AiFile_id_seq"'::regclass);

--
-- Name: AiInboxItem id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiInboxItem" ALTER COLUMN id SET DEFAULT nextval('public."AiInboxItem_id_seq"'::regclass);

--
-- Name: AiJob id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiJob" ALTER COLUMN id SET DEFAULT nextval('public."AiJob_id_seq"'::regclass);

--
-- Name: AiMemory id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiMemory" ALTER COLUMN id SET DEFAULT nextval('public."AiMemory_id_seq"'::regclass);

--
-- Name: AiMessage id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiMessage" ALTER COLUMN id SET DEFAULT nextval('public."AiMessage_id_seq"'::regclass);

--
-- Name: AiPlaybookEntry id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiPlaybookEntry" ALTER COLUMN id SET DEFAULT nextval('public."AiPlaybookEntry_id_seq"'::regclass);

--
-- Name: AiPlaybookRevision id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiPlaybookRevision" ALTER COLUMN id SET DEFAULT nextval('public."AiPlaybookRevision_id_seq"'::regclass);

--
-- Name: AiReport id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReport" ALTER COLUMN id SET DEFAULT nextval('public."AiReport_id_seq"'::regclass);

--
-- Name: AiReportFormVersion id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReportFormVersion" ALTER COLUMN id SET DEFAULT nextval('public."AiReportFormVersion_id_seq"'::regclass);

--
-- Name: AiReportVersion id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReportVersion" ALTER COLUMN id SET DEFAULT nextval('public."AiReportVersion_id_seq"'::regclass);

--
-- Name: AiStore id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiStore" ALTER COLUMN id SET DEFAULT nextval('public."AiStore_id_seq"'::regclass);

--
-- Name: AiStoreRevision id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiStoreRevision" ALTER COLUMN id SET DEFAULT nextval('public."AiStoreRevision_id_seq"'::regclass);

--
-- Name: AiStoreRow id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiStoreRow" ALTER COLUMN id SET DEFAULT nextval('public."AiStoreRow_id_seq"'::regclass);

--
-- Name: AiUsage id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiUsage" ALTER COLUMN id SET DEFAULT nextval('public."AiUsage_id_seq"'::regclass);

--
-- Name: AppEvent id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AppEvent" ALTER COLUMN id SET DEFAULT nextval('public."AppEvent_id_seq"'::regclass);

--
-- Name: AuditLog id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AuditLog" ALTER COLUMN id SET DEFAULT nextval('public."AuditLog_id_seq"'::regclass);

--
-- Name: Automation id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Automation" ALTER COLUMN id SET DEFAULT nextval('public."Automation_id_seq"'::regclass);

--
-- Name: AutomationIdea id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AutomationIdea" ALTER COLUMN id SET DEFAULT nextval('public."AutomationIdea_id_seq"'::regclass);

--
-- Name: AutomationRun id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AutomationRun" ALTER COLUMN id SET DEFAULT nextval('public."AutomationRun_id_seq"'::regclass);

--
-- Name: CenterStdTime id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CenterStdTime" ALTER COLUMN id SET DEFAULT nextval('public."CenterStdTime_id_seq"'::regclass);

--
-- Name: ChatGroup id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatGroup" ALTER COLUMN id SET DEFAULT nextval('public."ChatGroup_id_seq"'::regclass);

--
-- Name: ChatGroupMember id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatGroupMember" ALTER COLUMN id SET DEFAULT nextval('public."ChatGroupMember_id_seq"'::regclass);

--
-- Name: ChatMessage id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatMessage" ALTER COLUMN id SET DEFAULT nextval('public."ChatMessage_id_seq"'::regclass);

--
-- Name: ChatMessageHide id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatMessageHide" ALTER COLUMN id SET DEFAULT nextval('public."ChatMessageHide_id_seq"'::regclass);

--
-- Name: ChatReaction id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatReaction" ALTER COLUMN id SET DEFAULT nextval('public."ChatReaction_id_seq"'::regclass);

--
-- Name: CloseoutEntry id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CloseoutEntry" ALTER COLUMN id SET DEFAULT nextval('public."CloseoutEntry_id_seq"'::regclass);

--
-- Name: CloseoutNote id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CloseoutNote" ALTER COLUMN id SET DEFAULT nextval('public."CloseoutNote_id_seq"'::regclass);

--
-- Name: ConsumableCatalogueChange id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableCatalogueChange" ALTER COLUMN id SET DEFAULT nextval('public."ConsumableCatalogueChange_id_seq"'::regclass);

--
-- Name: ConsumableIssue id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssue" ALTER COLUMN id SET DEFAULT nextval('public."ConsumableIssue_id_seq"'::regclass);

--
-- Name: ConsumableIssueRevision id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssueRevision" ALTER COLUMN id SET DEFAULT nextval('public."ConsumableIssueRevision_id_seq"'::regclass);

--
-- Name: ConsumableItem id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableItem" ALTER COLUMN id SET DEFAULT nextval('public."ConsumableItem_id_seq"'::regclass);

--
-- Name: ConsumableLimit id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableLimit" ALTER COLUMN id SET DEFAULT nextval('public."ConsumableLimit_id_seq"'::regclass);

--
-- Name: DeptDayHours id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeptDayHours" ALTER COLUMN id SET DEFAULT nextval('public."DeptDayHours_id_seq"'::regclass);

--
-- Name: FloorLayout id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FloorLayout" ALTER COLUMN id SET DEFAULT nextval('public."FloorLayout_id_seq"'::regclass);

--
-- Name: FloorReminder id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FloorReminder" ALTER COLUMN id SET DEFAULT nextval('public."FloorReminder_id_seq"'::regclass);

--
-- Name: HandoverEntry id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."HandoverEntry" ALTER COLUMN id SET DEFAULT nextval('public."HandoverEntry_id_seq"'::regclass);

--
-- Name: Holiday id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Holiday" ALTER COLUMN id SET DEFAULT nextval('public."Holiday_id_seq"'::regclass);

--
-- Name: KpiSnapshot id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."KpiSnapshot" ALTER COLUMN id SET DEFAULT nextval('public."KpiSnapshot_id_seq"'::regclass);

--
-- Name: LoginFailure id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."LoginFailure" ALTER COLUMN id SET DEFAULT nextval('public."LoginFailure_id_seq"'::regclass);

--
-- Name: LvStdTime id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."LvStdTime" ALTER COLUMN id SET DEFAULT nextval('public."LvStdTime_id_seq"'::regclass);

--
-- Name: Machine id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Machine" ALTER COLUMN id SET DEFAULT nextval('public."Machine_id_seq"'::regclass);

--
-- Name: MachineDowntime id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MachineDowntime" ALTER COLUMN id SET DEFAULT nextval('public."MachineDowntime_id_seq"'::regclass);

--
-- Name: MachineItemTime id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MachineItemTime" ALTER COLUMN id SET DEFAULT nextval('public."MachineItemTime_id_seq"'::regclass);

--
-- Name: MachineRule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MachineRule" ALTER COLUMN id SET DEFAULT nextval('public."MachineRule_id_seq"'::regclass);

--
-- Name: ManualJob id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ManualJob" ALTER COLUMN id SET DEFAULT nextval('public."ManualJob_id_seq"'::regclass);

--
-- Name: ManualJobPart id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ManualJobPart" ALTER COLUMN id SET DEFAULT nextval('public."ManualJobPart_id_seq"'::regclass);

--
-- Name: MasterOrder id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MasterOrder" ALTER COLUMN id SET DEFAULT nextval('public."MasterOrder_id_seq"'::regclass);

--
-- Name: MaterialImport id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MaterialImport" ALTER COLUMN id SET DEFAULT nextval('public."MaterialImport_id_seq"'::regclass);

--
-- Name: MaterialRevision id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MaterialRevision" ALTER COLUMN id SET DEFAULT nextval('public."MaterialRevision_id_seq"'::regclass);

--
-- Name: MaterialUsage id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MaterialUsage" ALTER COLUMN id SET DEFAULT nextval('public."MaterialUsage_id_seq"'::regclass);

--
-- Name: MoMaterialBom id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialBom" ALTER COLUMN id SET DEFAULT nextval('public."MoMaterialBom_id_seq"'::regclass);

--
-- Name: MoMaterialBomLine id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialBomLine" ALTER COLUMN id SET DEFAULT nextval('public."MoMaterialBomLine_id_seq"'::regclass);

--
-- Name: MoMaterialEntry id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialEntry" ALTER COLUMN id SET DEFAULT nextval('public."MoMaterialEntry_id_seq"'::regclass);

--
-- Name: MoMaterialEntryLine id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialEntryLine" ALTER COLUMN id SET DEFAULT nextval('public."MoMaterialEntryLine_id_seq"'::regclass);

--
-- Name: MoMaterialSpec id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialSpec" ALTER COLUMN id SET DEFAULT nextval('public."MoMaterialSpec_id_seq"'::regclass);

--
-- Name: NestRun id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."NestRun" ALTER COLUMN id SET DEFAULT nextval('public."NestRun_id_seq"'::regclass);

--
-- Name: NestRunPart id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."NestRunPart" ALTER COLUMN id SET DEFAULT nextval('public."NestRunPart_id_seq"'::regclass);

--
-- Name: PhysicalStock id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PhysicalStock" ALTER COLUMN id SET DEFAULT nextval('public."PhysicalStock_id_seq"'::regclass);

--
-- Name: PlanOrder id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PlanOrder" ALTER COLUMN id SET DEFAULT nextval('public."PlanOrder_id_seq"'::regclass);

--
-- Name: PlanSchedule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PlanSchedule" ALTER COLUMN id SET DEFAULT nextval('public."PlanSchedule_id_seq"'::regclass);

--
-- Name: PowderScrap id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PowderScrap" ALTER COLUMN id SET DEFAULT nextval('public."PowderScrap_id_seq"'::regclass);

--
-- Name: PowderScrapRevision id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PowderScrapRevision" ALTER COLUMN id SET DEFAULT nextval('public."PowderScrapRevision_id_seq"'::regclass);

--
-- Name: PushSubscription id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PushSubscription" ALTER COLUMN id SET DEFAULT nextval('public."PushSubscription_id_seq"'::regclass);

--
-- Name: QueueNote id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."QueueNote" ALTER COLUMN id SET DEFAULT nextval('public."QueueNote_id_seq"'::regclass);

--
-- Name: ReturnEntry id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ReturnEntry" ALTER COLUMN id SET DEFAULT nextval('public."ReturnEntry_id_seq"'::regclass);

--
-- Name: RunOrderEntry id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RunOrderEntry" ALTER COLUMN id SET DEFAULT nextval('public."RunOrderEntry_id_seq"'::regclass);

--
-- Name: SheetCutLog id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SheetCutLog" ALTER COLUMN id SET DEFAULT nextval('public."SheetCutLog_id_seq"'::regclass);

--
-- Name: ShiftEntry id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ShiftEntry" ALTER COLUMN id SET DEFAULT nextval('public."ShiftEntry_id_seq"'::regclass);

--
-- Name: SimScenario id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SimScenario" ALTER COLUMN id SET DEFAULT nextval('public."SimScenario_id_seq"'::regclass);

--
-- Name: StageCapacity id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StageCapacity" ALTER COLUMN id SET DEFAULT nextval('public."StageCapacity_id_seq"'::regclass);

--
-- Name: StdFgMap id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StdFgMap" ALTER COLUMN id SET DEFAULT nextval('public."StdFgMap_id_seq"'::regclass);

--
-- Name: StdTime id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StdTime" ALTER COLUMN id SET DEFAULT nextval('public."StdTime_id_seq"'::regclass);

--
-- Name: Task id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Task" ALTER COLUMN id SET DEFAULT nextval('public."Task_id_seq"'::regclass);

--
-- Name: TaskAssignee id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskAssignee" ALTER COLUMN id SET DEFAULT nextval('public."TaskAssignee_id_seq"'::regclass);

--
-- Name: TaskRepeat id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskRepeat" ALTER COLUMN id SET DEFAULT nextval('public."TaskRepeat_id_seq"'::regclass);

--
-- Name: TaskTemplate id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskTemplate" ALTER COLUMN id SET DEFAULT nextval('public."TaskTemplate_id_seq"'::regclass);

--
-- Name: TaskUpdate id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskUpdate" ALTER COLUMN id SET DEFAULT nextval('public."TaskUpdate_id_seq"'::regclass);

--
-- Name: User id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."User" ALTER COLUMN id SET DEFAULT nextval('public."User_id_seq"'::regclass);

--
-- Name: UserPref id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserPref" ALTER COLUMN id SET DEFAULT nextval('public."UserPref_id_seq"'::regclass);

--
-- Name: Worker id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Worker" ALTER COLUMN id SET DEFAULT nextval('public."Worker_id_seq"'::regclass);

--
-- Name: WorklistDateOverride id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WorklistDateOverride" ALTER COLUMN id SET DEFAULT nextval('public."WorklistDateOverride_id_seq"'::regclass);

--
-- Name: WorklistLineHide id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WorklistLineHide" ALTER COLUMN id SET DEFAULT nextval('public."WorklistLineHide_id_seq"'::regclass);

--
-- Name: WorklistMachine id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WorklistMachine" ALTER COLUMN id SET DEFAULT nextval('public."WorklistMachine_id_seq"'::regclass);

--
-- Name: WorklistPush id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WorklistPush" ALTER COLUMN id SET DEFAULT nextval('public."WorklistPush_id_seq"'::regclass);

--
-- Data for Name: AiAccess; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiAction; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiCheck; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiConversation; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiFeedback; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiFile; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiInboxItem; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiJob; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiMemory; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiMessage; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiPlaybookEntry; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiPlaybookRevision; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiReport; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiReportForm; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiReportFormVersion; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiReportVersion; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiStore; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiStoreRevision; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiStoreRow; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AiUsage; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AppEvent; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: Automation; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AutomationIdea; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: AutomationRun; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: CenterStdTime; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (1, 100, 'CF', 'Cutting', 0.209, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (2, 100, 'CF', 'Bending', 0.346, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (3, 100, 'TC', 'Cutting', 0.539, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (4, 100, 'TN', 'Cutting', 0.579, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (5, 100, 'TN', 'Bending', 0.957, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (6, 100, 'TN', 'Fins', 2.098, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (7, 100, 'CB', 'Cutting', 0.166, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (8, 100, 'CB', 'Bending', 0.275, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (9, 200, 'CF', 'Cutting', 0.197, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (10, 200, 'CF', 'Bending', 0.325, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (11, 200, 'TC', 'Cutting', 0.507, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (12, 200, 'TN', 'Cutting', 0.609, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (13, 200, 'TN', 'Bending', 1.006, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (14, 200, 'TN', 'Fins', 2.206, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (15, 200, 'CB', 'Cutting', 0.156, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (16, 200, 'CB', 'Bending', 0.258, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (17, 300, 'CF', 'Cutting', 0.184, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (18, 300, 'CF', 'Bending', 0.304, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (19, 300, 'TC', 'Cutting', 0.474, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (20, 300, 'TN', 'Cutting', 0.766, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (21, 300, 'TN', 'Bending', 1.267, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (22, 300, 'TN', 'Fins', 2.778, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (23, 300, 'CB', 'Cutting', 0.146, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (24, 300, 'CB', 'Bending', 0.241, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (25, 500, 'CF', 'Cutting', 0.185, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (26, 500, 'CF', 'Bending', 0.307, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (27, 500, 'TC', 'Cutting', 0.508, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (28, 500, 'TN', 'Cutting', 1.131, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (29, 500, 'TN', 'Bending', 1.87, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (30, 500, 'TN', 'Fins', 4.1, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (31, 500, 'CB', 'Cutting', 0.166, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (32, 500, 'CB', 'Bending', 0.274, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (33, 1000, 'CF', 'Cutting', 0.177, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (34, 1000, 'CF', 'Bending', 0.292, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (35, 1000, 'TC', 'Cutting', 0.484, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (36, 1000, 'TN', 'Cutting', 1.154, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (37, 1000, 'TN', 'Bending', 1.907, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (38, 1000, 'TN', 'Fins', 4.183, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (39, 1000, 'CB', 'Cutting', 0.158, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (40, 1000, 'CB', 'Bending', 0.261, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (41, 1500, 'CF', 'Cutting', 0.165, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (42, 1500, 'CF', 'Bending', 0.273, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (43, 1500, 'TC', 'Cutting', 0.453, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (44, 1500, 'TN', 'Cutting', 1.183, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (45, 1500, 'TN', 'Bending', 1.955, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (46, 1500, 'TN', 'Fins', 4.288, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (47, 1500, 'CB', 'Cutting', 0.148, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (48, 1500, 'CB', 'Bending', 0.244, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (49, 2000, 'CF', 'Cutting', 0.233, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (50, 2000, 'CF', 'Bending', 0.385, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (51, 2000, 'TC', 'Cutting', 0.664, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (52, 2000, 'TN', 'Cutting', 1.882, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (53, 2000, 'TN', 'Bending', 3.11, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (54, 2000, 'TN', 'Fins', 6.82, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (55, 2000, 'CB', 'Cutting', 0.211, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (56, 2000, 'CB', 'Bending', 0.349, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (57, 2500, 'CF', 'Cutting', 0.225, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (58, 2500, 'CF', 'Bending', 0.371, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (59, 2500, 'TC', 'Cutting', 0.641, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (60, 2500, 'TN', 'Cutting', 2.092, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (61, 2500, 'TN', 'Bending', 3.458, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (62, 2500, 'TN', 'Fins', 7.584, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (63, 2500, 'CB', 'Cutting', 0.204, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (64, 2500, 'CB', 'Bending', 0.337, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (65, 3000, 'CF', 'Cutting', 0.218, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (66, 3000, 'CF', 'Bending', 0.36, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (67, 3000, 'TC', 'Cutting', 0.622, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (68, 3000, 'TN', 'Cutting', 2.337, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (69, 3000, 'TN', 'Bending', 3.863, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (70, 3000, 'TN', 'Fins', 8.472, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (71, 3000, 'CB', 'Cutting', 0.198, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (72, 3000, 'CB', 'Bending', 0.327, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (73, 4000, 'CF', 'Cutting', 0.218, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (74, 4000, 'CF', 'Bending', 0.36, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (75, 4000, 'TC', 'Cutting', 0.622, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (76, 4000, 'TN', 'Cutting', 2.337, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (77, 4000, 'TN', 'Bending', 3.863, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (78, 4000, 'TN', 'Fins', 8.472, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (79, 4000, 'CB', 'Cutting', 0.198, 'Manpower plan sheet', '2026-11-19 18:49:52.416');
INSERT INTO public."CenterStdTime" (id, kva, item, center, "hoursPerPc", "setBy", "updatedAt") VALUES (80, 4000, 'CB', 'Bending', 0.327, 'Manpower plan sheet', '2026-11-19 18:49:52.416');

--
-- Data for Name: ChatGroup; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ChatGroupMember; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ChatMessage; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ChatMessageHide; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ChatReaction; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: CloseoutEntry; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: CloseoutNote; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ConsumableCatalogueChange; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (1, 28, 'limit', 33, 'update', '{"qty": 15.000, "basis": "pool", "period": "day", "departments": "WeldingLV"}', '{"qty": 90.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', NULL, 'System — daily limits made weekly (× 6 working days)', '2026-11-19 18:49:52.119');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (2, 28, 'limit', 34, 'update', '{"qty": 15.000, "basis": "pool", "period": "day", "departments": "WeldingTX"}', '{"qty": 90.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', NULL, 'System — daily limits made weekly (× 6 working days)', '2026-11-19 18:49:52.119');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (3, 33, 'limit', 40, 'update', '{"qty": 30.000, "basis": "pool", "period": "day", "departments": "PaintingTX"}', '{"qty": 180.000, "basis": "pool", "period": "week", "departments": "PaintingTX"}', NULL, 'System — daily limits made weekly (× 6 working days)', '2026-11-19 18:49:52.119');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (4, 1, 'limit', 1, 'update', '{"qty": 5.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 20.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (5, 2, 'limit', 2, 'update', '{"qty": 5.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 20.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (6, 3, 'limit', 3, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "Channels"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "Channels"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (7, 4, 'limit', 4, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "Channels"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "Channels"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (8, 5, 'limit', 5, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "Channels"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "Channels"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (9, 6, 'limit', 6, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "Channels"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "Channels"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (10, 7, 'limit', 7, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "Channels"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "Channels"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (11, 8, 'limit', 8, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "Channels"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "Channels"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (12, 9, 'limit', 9, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "Channels"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "Channels"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (13, 10, 'limit', 10, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "Channels"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "Channels"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (14, 11, 'limit', 11, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "Channels"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "Channels"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (15, 12, 'limit', 12, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "Channels"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "Channels"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (16, 13, 'limit', 13, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "ShotBlast"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "ShotBlast"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (17, 14, 'limit', 14, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (18, 15, 'limit', 15, 'update', '{"qty": 1.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 4.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (19, 16, 'limit', 16, 'update', '{"qty": 15.000, "basis": "pool", "period": "week", "departments": "PaintingTX"}', '{"qty": 60.000, "basis": "pool", "period": "month", "departments": "PaintingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (20, 16, 'limit', 17, 'update', '{"qty": 15.000, "basis": "pool", "period": "week", "departments": "PaintingLV"}', '{"qty": 60.000, "basis": "pool", "period": "month", "departments": "PaintingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (21, 17, 'limit', 18, 'update', '{"qty": 15.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 60.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (22, 17, 'limit', 19, 'update', '{"qty": 15.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 60.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (23, 18, 'limit', 20, 'update', '{"qty": 15.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 60.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (24, 18, 'limit', 21, 'update', '{"qty": 15.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 60.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (25, 19, 'limit', 22, 'update', '{"qty": 15.000, "basis": "pool", "period": "week", "departments": "PaintingTX"}', '{"qty": 60.000, "basis": "pool", "period": "month", "departments": "PaintingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (26, 21, 'limit', 24, 'update', '{"qty": 20.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 80.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (27, 22, 'limit', 25, 'update', '{"qty": 5.000, "basis": "pool", "period": "week", "departments": "PaintingTX"}', '{"qty": 20.000, "basis": "pool", "period": "month", "departments": "PaintingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (28, 24, 'limit', 27, 'update', '{"qty": 10.000, "basis": "pool", "period": "week", "departments": "*"}', '{"qty": 40.000, "basis": "pool", "period": "month", "departments": "*"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (29, 26, 'limit', 29, 'update', '{"qty": 15.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 60.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (30, 26, 'limit', 30, 'update', '{"qty": 15.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 60.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (31, 27, 'limit', 31, 'update', '{"qty": 2.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 8.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (32, 27, 'limit', 32, 'update', '{"qty": 2.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 8.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (33, 29, 'limit', 35, 'update', '{"qty": 60.000, "basis": "pool", "period": "week", "departments": "PaintingTX"}', '{"qty": 240.000, "basis": "pool", "period": "month", "departments": "PaintingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (34, 30, 'limit', 36, 'update', '{"qty": 4.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 16.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (35, 30, 'limit', 37, 'update', '{"qty": 4.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 16.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (36, 31, 'limit', 38, 'update', '{"qty": 12.000, "basis": "pool", "period": "week", "departments": "PaintingLV"}', '{"qty": 48.000, "basis": "pool", "period": "month", "departments": "PaintingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (37, 32, 'limit', 39, 'update', '{"qty": 100.000, "basis": "pool", "period": "week", "departments": "PaintingTX"}', '{"qty": 400.000, "basis": "pool", "period": "month", "departments": "PaintingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (38, 34, 'limit', 41, 'update', '{"qty": 50.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 200.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (39, 34, 'limit', 42, 'update', '{"qty": 50.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 200.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (40, 34, 'limit', 43, 'update', '{"qty": 50.000, "basis": "pool", "period": "week", "departments": "PaintingTX"}', '{"qty": 200.000, "basis": "pool", "period": "month", "departments": "PaintingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (41, 34, 'limit', 44, 'update', '{"qty": 50.000, "basis": "pool", "period": "week", "departments": "PaintingLV"}', '{"qty": 200.000, "basis": "pool", "period": "month", "departments": "PaintingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (42, 35, 'limit', 45, 'update', '{"qty": 2.000, "basis": "person", "period": "week", "departments": "LaserCutTX,BendingTX,Channels,Fins,WeldingTX,LaserCutLV,Punching,BendingLV,WeldingLV"}', '{"qty": 8.000, "basis": "person", "period": "month", "departments": "LaserCutTX,BendingTX,Channels,Fins,WeldingTX,LaserCutLV,Punching,BendingLV,WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (43, 36, 'limit', 46, 'update', '{"qty": 40.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 160.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (44, 36, 'limit', 47, 'update', '{"qty": 40.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 160.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (45, 37, 'limit', 48, 'update', '{"qty": 30.000, "basis": "pool", "period": "week", "departments": "LaserCutTX,BendingTX,Channels,Fins,LaserCutLV,Punching,BendingLV"}', '{"qty": 120.000, "basis": "pool", "period": "month", "departments": "LaserCutTX,BendingTX,Channels,Fins,LaserCutLV,Punching,BendingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (46, 39, 'limit', 51, 'update', '{"qty": 6.000, "basis": "pool", "period": "week", "departments": "PaintingTX"}', '{"qty": 24.000, "basis": "pool", "period": "month", "departments": "PaintingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (47, 39, 'limit', 52, 'update', '{"qty": 6.000, "basis": "pool", "period": "week", "departments": "PaintingLV"}', '{"qty": 24.000, "basis": "pool", "period": "month", "departments": "PaintingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (48, 42, 'limit', 56, 'update', '{"qty": 80.000, "basis": "pool", "period": "week", "departments": "*"}', '{"qty": 320.000, "basis": "pool", "period": "month", "departments": "*"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (49, 43, 'limit', 57, 'update', '{"qty": 10.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 40.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (50, 43, 'limit', 58, 'update', '{"qty": 10.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 40.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (51, 46, 'limit', 62, 'update', '{"qty": 5.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 20.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (52, 46, 'limit', 63, 'update', '{"qty": 5.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 20.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (53, 28, 'limit', 33, 'update', '{"qty": 90.000, "basis": "pool", "period": "week", "departments": "WeldingLV"}', '{"qty": 360.000, "basis": "pool", "period": "month", "departments": "WeldingLV"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (54, 28, 'limit', 34, 'update', '{"qty": 90.000, "basis": "pool", "period": "week", "departments": "WeldingTX"}', '{"qty": 360.000, "basis": "pool", "period": "month", "departments": "WeldingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableCatalogueChange" (id, "itemId", entity, "entityId", action, before, after, "byId", by, at) VALUES (55, 33, 'limit', 40, 'update', '{"qty": 180.000, "basis": "pool", "period": "week", "departments": "PaintingTX"}', '{"qty": 720.000, "basis": "pool", "period": "month", "departments": "PaintingTX"}', NULL, 'System — weekly limits made monthly (× 4 weeks)', '2026-11-19 18:49:52.123');

--
-- Data for Name: ConsumableHeadcount; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ConsumableIssue; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ConsumableIssueRecipient; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ConsumableIssueRevision; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ConsumableItem; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (1, NULL, 'Black Marker', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (2, NULL, 'Red Marker', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (3, 'C-CON-DRB-04', 'Drill Bit 4mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (4, 'C-CON-DRB-05', 'Drill Bit 5mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (5, 'C-CON-DRB-06', 'Drill Bit 6mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (6, 'C-CON-DRB-08', 'Drill Bit 8mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (7, 'C-CON-DRB-10', 'Drill Bit 10mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (8, 'C-CON-DRB-12', 'Drill Bit 12mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (9, 'C-CON-DRB-14', 'Drill Bit 14mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (10, 'C-CON-DRB-16', 'Drill Bit 16mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (11, 'C-CON-DRB-18', 'Drill Bit 18mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (12, 'C-CON-DRB-22', 'Drill Bit 22mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (13, 'C-CON-TOL-AGD-SS-17mm', 'Air Gun Drive Short Socket 17mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (14, 'C-TOL-SS-HT-M8', 'Hand Tap - SS - M8', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (15, 'C-TOL-SS-HT-M10', 'Hand Tap - SS - M10', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (16, 'C-CON-WRP-RL', 'Wrapping Plastic Roll', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (17, 'C-CON-GRD-115x6x22.23', 'Grinding Disk 115x6x22.23mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (18, 'C-CON-FLD-115x6x22.23', 'Flap Disk 115x6x22.23mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (19, 'C-CON-MTP-AA', 'Masking Tape, 2 inches', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (20, 'C-CON-STRP-BLT', 'Plastic Strap Belt - Roll', 'PC', '1 month', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (21, 'C-CON-DA-SKD-S2', 'SKD-S2 Developer Aerosol', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (22, 'C-CON-PBR-01', 'Paint Brush 1"', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (23, 'C-CON-LOCTITE-LB-8201', 'LOCTITE® LB 8201 Lubricant Multi Spray', 'PC', '3 Month', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (24, 'C-CON-CLEAN-CLOTH', 'Cleaning Cloth', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (25, 'C-CON-PTX-AA', 'PATTEX', 'PC', '3 Month', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (26, 'C-CON-GRD-115X1X22.23', 'Cutting Disk 115x1x22.23mm', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (27, 'C-CON-WBAS-WL', 'Water Base Anti Spatter (20 Ltr./Drum)', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (28, 'C-WELD-SPT', 'S-WELD Spatter Guard', 'PC', 'Every day', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (29, 'C-CON-SP-120CW', 'Sand Paper - 120CW', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (30, 'C-TOL-MW-NG', 'Mig Welding Nozzle Gel', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (31, 'C-CON-GRD-SND-125', 'Sanding Disk - RB346 23 MAX P100 Self Stick 125MM', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (32, 'C-CON-STRP-BLT-CLP', 'Strap Belt Clip', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (33, 'C-CON-GLV-COTT', 'Cotton Gloves', 'PC', 'Every day', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (34, 'C-SEFTY-FM-N95', 'Face Mask - N95 Filter', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (35, 'C-CON-GLV-CR', 'Cut Resistant Gloves - Ninja', 'PC', 'Qty for one person', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (36, 'C-CON-GLV-AB', 'Welding Hand Gloves', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (37, 'C-CON-EP-CT', 'Ear Plug - Corded Type', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (38, 'C-SEFTY-FM', 'Face Mask - Box', 'PC', '1 month', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (39, 'C-CON-P-UNIFORM', 'Painting Uniform', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (40, 'C-SEFTY-FM-6003', 'Face Mask Filter - 6003 - 3M', 'PC', '1 month', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (41, 'C-SEFTY-FM-6200', 'Face Mask - 6200 - 3M', 'PC', '1 month', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (42, 'C-CON-GOGGLE-S', 'Safety Goggle White', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (43, 'C-CON-WBG-AA', 'Welding Black Glass', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (44, 'C-SEFTY-FM-6000', 'Face Mask - 6000 - 3M', 'PC', '1 month', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (45, 'C-CON-GOGGLE-B', 'Safety Goggle Black', 'PC', '1 month', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (46, 'C-CON-WL-APRON', 'Welder Apron', 'PC', NULL, true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableItem" (id, code, name, uom, remark, active, "createdAt", "updatedAt") VALUES (47, 'C-W-HELMET', 'Welding Helmet Plastic Black EN175', 'PC', '1 month', true, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');

--
-- Data for Name: ConsumableLimit; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (23, 20, 'PaintingTX', 'pool', 'month', 3.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (26, 23, '*', 'pool', 'quarter', 1.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (28, 25, '*', 'pool', 'quarter', 1.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (49, 38, 'PaintingTX', 'pool', 'month', 1.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (50, 38, 'PaintingLV', 'pool', 'month', 1.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (53, 40, 'PaintingTX', 'pool', 'month', 5.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (54, 40, 'PaintingLV', 'pool', 'month', 5.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (55, 41, 'PaintingTX,PaintingLV', 'pool', 'month', 1.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (59, 44, 'PaintingTX,PaintingLV', 'pool', 'month', 1.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (60, 45, 'WeldingLV', 'pool', 'month', 5.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (61, 45, 'WeldingTX', 'pool', 'month', 5.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (64, 47, 'WeldingTX,WeldingLV', 'pool', 'month', 1.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.075');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (1, 1, 'WeldingLV', 'pool', 'month', 20.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (2, 2, 'WeldingLV', 'pool', 'month', 20.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (3, 3, 'Channels', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (4, 4, 'Channels', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (5, 5, 'Channels', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (6, 6, 'Channels', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (7, 7, 'Channels', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (8, 8, 'Channels', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (9, 9, 'Channels', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (10, 10, 'Channels', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (11, 11, 'Channels', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (12, 12, 'Channels', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (13, 13, 'ShotBlast', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (14, 14, 'WeldingLV', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (15, 15, 'WeldingLV', 'pool', 'month', 4.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (16, 16, 'PaintingTX', 'pool', 'month', 60.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (17, 16, 'PaintingLV', 'pool', 'month', 60.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (18, 17, 'WeldingLV', 'pool', 'month', 60.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (19, 17, 'WeldingTX', 'pool', 'month', 60.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (20, 18, 'WeldingLV', 'pool', 'month', 60.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (21, 18, 'WeldingTX', 'pool', 'month', 60.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (22, 19, 'PaintingTX', 'pool', 'month', 60.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (24, 21, 'WeldingTX', 'pool', 'month', 80.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (25, 22, 'PaintingTX', 'pool', 'month', 20.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (27, 24, '*', 'pool', 'month', 40.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (29, 26, 'WeldingLV', 'pool', 'month', 60.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (30, 26, 'WeldingTX', 'pool', 'month', 60.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (31, 27, 'WeldingLV', 'pool', 'month', 8.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (32, 27, 'WeldingTX', 'pool', 'month', 8.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (35, 29, 'PaintingTX', 'pool', 'month', 240.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (36, 30, 'WeldingLV', 'pool', 'month', 16.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (37, 30, 'WeldingTX', 'pool', 'month', 16.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (38, 31, 'PaintingLV', 'pool', 'month', 48.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (39, 32, 'PaintingTX', 'pool', 'month', 400.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (41, 34, 'WeldingLV', 'pool', 'month', 200.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (42, 34, 'WeldingTX', 'pool', 'month', 200.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (43, 34, 'PaintingTX', 'pool', 'month', 200.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (44, 34, 'PaintingLV', 'pool', 'month', 200.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (45, 35, 'LaserCutTX,BendingTX,Channels,Fins,WeldingTX,LaserCutLV,Punching,BendingLV,WeldingLV', 'person', 'month', 8.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (46, 36, 'WeldingLV', 'pool', 'month', 160.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (47, 36, 'WeldingTX', 'pool', 'month', 160.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (48, 37, 'LaserCutTX,BendingTX,Channels,Fins,LaserCutLV,Punching,BendingLV', 'pool', 'month', 120.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (51, 39, 'PaintingTX', 'pool', 'month', 24.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (52, 39, 'PaintingLV', 'pool', 'month', 24.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (56, 42, '*', 'pool', 'month', 320.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (57, 43, 'WeldingLV', 'pool', 'month', 40.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (58, 43, 'WeldingTX', 'pool', 'month', 40.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (62, 46, 'WeldingLV', 'pool', 'month', 20.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (63, 46, 'WeldingTX', 'pool', 'month', 20.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (33, 28, 'WeldingLV', 'pool', 'month', 360.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (34, 28, 'WeldingTX', 'pool', 'month', 360.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');
INSERT INTO public."ConsumableLimit" (id, "itemId", departments, basis, period, qty, "createdAt", "updatedAt") VALUES (40, 33, 'PaintingTX', 'pool', 'month', 720.000, '2026-11-19 18:49:52.075', '2026-11-19 18:49:52.123');

--
-- Data for Name: DashboardLayout; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: DeptDayHours; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: FloorLayout; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: FloorReminder; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: HandoverEntry; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: Holiday; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: KpiSnapshot; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: LoginFailure; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: LvStdTime; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (1, 'FG-SUSA-8569114', 'FG_SEC_USS_ALU_1000kVA_13.8/0.4kV, 60Hz_MB_9114', 'USS', 6.5, 5.5, 9, 2.2, 4.5, 64.2, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (2, 'FG-SUSA-8569115', 'FG_SEC_USS_ALU_1000kVA_13.8/0.4kV, 60Hz_MO_9115', 'USS', 6.5, 5.5, 9, 2.2, 4.5, 60.62, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (3, 'FG-SUSA-8567023', 'FG_SEC_USS_ALU_1000kVA_13.8/0.4|0.23kV, 60Hz_MO_7023', 'USS', 7.5, 6.2, 10.1, 2.2, 5, 77.3, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (4, 'FG-SUSA-8569116', 'FG_SEC_USS_ALU_1000kVA_33/0.4kV, 60Hz_MB_9116', 'USS', 6.5, 5.5, 9, 2.2, 4.5, 64.2, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (5, 'FG-SUSA-8569117', NULL, 'USS', 6.5, 5.5, 9, 2.2, 4.5, 62.2, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (6, 'FG-SUSA-8567055', 'FG_SEC_USS_ALU_1000kVA_33/0.4|0.23kV, 60Hz_MB_7055', 'USS', 7.5, 6.2, 10.1, 2.2, 5, 77.3, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (7, 'FG-SUSA-8567019', NULL, 'USS', 7.5, 6.2, 10.1, 2.2, 5, 77.3, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (8, 'FG-SUSA-8569102', NULL, 'USS', 7.5, 6.2, 10.1, 2.2, 5, 77.3, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (9, 'FG-SUSA-8569103', NULL, 'USS', 7.5, 6.2, 10.1, 2.2, 5, 68.2, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (10, 'FG-SUSA-8569105', NULL, 'USS', 7.5, 6.2, 10.1, 2.2, 5, 77.3, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (11, 'FG-SUSA-8569106', NULL, 'USS', 7.5, 6.2, 10.1, 2.2, 5, 67.5, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (12, 'FG-SUSA-8569104', 'FG_SEC_USS_ALU_1500kVA_13.8/0.4kV, 60Hz_MO_9104', 'USS', 7.5, 6.2, 10.1, 2.2, 5, 77.3, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (13, 'FG-SUSA-8567020', 'FG_SEC_USS_ALU_1500kVA_13.8/0.4|0.23kV, 60Hz_MB_7020', 'USS', 8, 6.9, 12, 2.2, 5.5, 88.8, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (14, 'FG-SUSA-8567024', 'FG_SEC_USS_ALU_1500kVA_13.8/0.4|0.23kV, 60Hz_MO_7024', 'USS', 8, 6.9, 12, 2.2, 5.5, 88.8, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (15, 'FG-SUSA-8569100', 'FG_SEC_USS_ALU_500kVA_13.8/0.4kV, 60Hz_MB_9100', 'USS', 6.1, 4.3, 8.4, 2.2, 4.5, 56.32, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (16, 'FG-SUSA-8569107', 'FG_SEC_USS_ALU_500kVA_13.8/0.4kV, 60Hz_MO_9107', 'USS', 6.1, 4.3, 8.4, 2.2, 4.5, 52.2, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (17, 'FG-SUSA-8567022', 'FG_SEC_USS_ALU_500kVA_13.8/0.4|0.23kV, 60Hz_MO_7022', 'USS', 6.5, 5.5, 9, 2.2, 4.5, 60.52, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (18, 'FG-SUSA-8569108', 'FG_SEC_USS_ALU_500kVA_33/0.4kV, 60Hz_MB_9108', 'USS', 6.1, 4.3, 8.4, 2.2, 4.5, 56.32, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (19, 'FG-SUSA-8569109', 'FG_SEC_USS_ALU_500kVA_33/0.4kV, 60Hz_MO_9109', 'USS', 6.1, 4.3, 8.4, 2.2, 4.5, 52.2, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (20, 'FG-SUSA-8567018', NULL, 'USS', 6.5, 5.5, 9, 2.2, 4.5, 58.52, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (21, 'FG-SUSA-8567054', 'FG_SEC_USS_ALU_500kVA_33/0.4|0.23kV, 60Hz_MB_7054', 'USS', 6.5, 5.5, 9, 2.2, 4.5, 63.2, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (22, 'FG-SUSA-8567051', 'FG_SEC_USS_ALU_500kVA_33/0.4|0.23kV, 60Hz_MO_7051', 'USS', 6.5, 5.5, 9, 2.2, 4.5, 60.7, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (23, 'FG-LV-B-DMB-000002', 'DMB', 'MB', 0.5, 0.55, 2, 0, 0.3, 6.185, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (24, 'FG-LV-B-DMB-000001', 'SMB', 'MB', 0.37, 0.55, 1.5, 0, 0.264, 4.779, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (25, 'FG-LV-B-DFP-000001', 'FP 5W', 'FP', 1.04, 2.2, 4, 0, 0.6, 11.864, '2026-11-19 18:49:52.042');
INSERT INTO public."LvStdTime" (id, fg, description, kind, "cutH", "bendH", "weldH", "shbH", "paintH", "totalH", "updatedAt") VALUES (26, 'FG-LV-B-DFP-000002', 'FP3W', 'FP', 1.24, 2.7, 4, 0, 0.6, 15.554, '2026-11-19 18:49:52.042');

--
-- Data for Name: Machine; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (17, 'BND-1', 'Bending presses', 'Cut', 'Bending', 88, true, 13, '2026-11-19 18:49:51.973', '2026-11-19 18:49:51.973');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (1, 'B4-10', 'Bodor 3K watt', 'Cut', 'Cutting', 15, true, 1, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (2, 'B4-09', 'Bodor 6K watt', 'Cut', 'Cutting', 15, true, 2, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (3, 'B4-07', 'Yawy 1K watt', 'Cut', 'Cutting', 15, true, 3, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (4, 'B4-06', 'Yawy Punching', 'Cut', 'Cutting', 15, true, 4, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (5, 'B4-05', 'Yawy Punching', 'Cut', 'Cutting', 15, true, 5, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (6, 'B4-04', 'Yawy Punching', 'Cut', 'Cutting', 15, true, 6, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (7, 'B4-03', 'Yawy Punching', 'Cut', 'Cutting', 15, true, 7, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (8, 'B4-18', 'Laser Tubes', 'Cut', 'Tubes', 15, true, 8, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (10, 'B4-16', 'Laser Roll Blank', 'Cut', 'RollBlank', 15, true, 10, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (11, 'B4-12', 'GF 6k watt', 'Cut', 'Cutting', 15, true, 11, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (12, 'B4-11', 'GF 6k watt', 'Cut', 'Cutting', 15, true, 12, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (9, 'B5-02', 'Fins', 'Cut', 'Fins', 110, true, 9, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (13, 'SB-1', 'Shot blast 1', 'ShotBlast', 'Line', 22, true, 1, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (14, 'SB-2', 'Shot blast 2', 'ShotBlast', 'Line', 22, true, 2, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (15, 'PL-1', 'Paint line 1', 'Painting', 'Line', 159.5, true, 1, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');
INSERT INTO public."Machine" (id, code, name, dept, center, "hoursPerDay", active, "sortOrder", "createdAt", "updatedAt") VALUES (16, 'PL-2', 'Paint line 2', 'Painting', 'Line', 159.5, true, 2, '2026-11-19 18:49:51.936', '2026-11-19 18:49:51.936');

--
-- Data for Name: MachineDowntime; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: MachineItemTime; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: MachineRule; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ManualJob; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ManualJobPart; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: MasterOrder; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."MasterOrder" (id, mo, soi, urgent, customer, "fgCode", bom, kva, rating, "secItem", "planQty", "colorRal", remarks, source, status, "ospCF", "ospTC", "ospTN", "ospCB", "excludedItems", "closedAt", "createdAt", "updatedAt", priority, months, fins, "crcSize", sfm, line, product, "ospEncloser", "materialsRemarks", "holdAt", "holdNote", "holdBy", "includedItems", "pendingPlanQty", "pendingQtyMonth", "pendingQtyAt", family, "autoCloseOff", "autoClosedAt", "mbKind", "sheetMonth", "sheetRow") VALUES (1, 'SF01/MO/19808-001', 'S01340-1', true, 'PRI', 'FG-SDMB-8421036', 'FG-SDMB-8421036', NULL, NULL, '908421036', 70, NULL, NULL, 'October 2026', 'open', 0, 0, 0, 0, NULL, NULL, '2026-11-19 18:49:52.165', '2026-11-19 18:49:52.165', false, 'October 2026', NULL, NULL, NULL, 'LV', 'CTMB', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'MB', false, NULL, NULL, NULL, NULL);
INSERT INTO public."MasterOrder" (id, mo, soi, urgent, customer, "fgCode", bom, kva, rating, "secItem", "planQty", "colorRal", remarks, source, status, "ospCF", "ospTC", "ospTN", "ospCB", "excludedItems", "closedAt", "createdAt", "updatedAt", priority, months, fins, "crcSize", sfm, line, product, "ospEncloser", "materialsRemarks", "holdAt", "holdNote", "holdBy", "includedItems", "pendingPlanQty", "pendingQtyMonth", "pendingQtyAt", family, "autoCloseOff", "autoClosedAt", "mbKind", "sheetMonth", "sheetRow") VALUES (2, 'SF01/MO/19809', 'S01340-2', true, 'PRI', 'FG-SDMB-8421033', 'FG-SDMB-8421033', NULL, NULL, '908421033', 50, NULL, NULL, 'October 2026', 'open', 0, 0, 0, 0, NULL, NULL, '2026-11-19 18:49:52.165', '2026-11-19 18:49:52.165', false, 'October 2026', NULL, NULL, NULL, 'LV', 'CTMB', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'MB', false, NULL, NULL, NULL, NULL);
INSERT INTO public."MasterOrder" (id, mo, soi, urgent, customer, "fgCode", bom, kva, rating, "secItem", "planQty", "colorRal", remarks, source, status, "ospCF", "ospTC", "ospTN", "ospCB", "excludedItems", "closedAt", "createdAt", "updatedAt", priority, months, fins, "crcSize", sfm, line, product, "ospEncloser", "materialsRemarks", "holdAt", "holdNote", "holdBy", "includedItems", "pendingPlanQty", "pendingQtyMonth", "pendingQtyAt", family, "autoCloseOff", "autoClosedAt", "mbKind", "sheetMonth", "sheetRow") VALUES (3, 'SF01/MO/19810', 'S01340-3', true, 'PRI', 'FG-SDMB-8421034', 'FG-SDMB-8421034', NULL, NULL, '908421034', 12, NULL, NULL, 'October 2026', 'open', 0, 0, 0, 0, NULL, NULL, '2026-11-19 18:49:52.165', '2026-11-19 18:49:52.165', false, 'October 2026', NULL, NULL, NULL, 'LV', 'CTMB', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'MB', false, NULL, NULL, NULL, NULL);
INSERT INTO public."MasterOrder" (id, mo, soi, urgent, customer, "fgCode", bom, kva, rating, "secItem", "planQty", "colorRal", remarks, source, status, "ospCF", "ospTC", "ospTN", "ospCB", "excludedItems", "closedAt", "createdAt", "updatedAt", priority, months, fins, "crcSize", sfm, line, product, "ospEncloser", "materialsRemarks", "holdAt", "holdNote", "holdBy", "includedItems", "pendingPlanQty", "pendingQtyMonth", "pendingQtyAt", family, "autoCloseOff", "autoClosedAt", "mbKind", "sheetMonth", "sheetRow") VALUES (4, 'SF01/MO/16604', 'S01086-3', true, 'PRI', 'FG-SDMB-8421036', 'FG-SDMB-8421036', NULL, NULL, '908421036', 40, NULL, NULL, 'October 2026', 'open', 0, 0, 0, 0, NULL, NULL, '2026-11-19 18:49:52.165', '2026-11-19 18:49:52.165', false, 'October 2026', NULL, NULL, NULL, 'LV', 'CTMB', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'MB', false, NULL, NULL, NULL, NULL);
INSERT INTO public."MasterOrder" (id, mo, soi, urgent, customer, "fgCode", bom, kva, rating, "secItem", "planQty", "colorRal", remarks, source, status, "ospCF", "ospTC", "ospTN", "ospCB", "excludedItems", "closedAt", "createdAt", "updatedAt", priority, months, fins, "crcSize", sfm, line, product, "ospEncloser", "materialsRemarks", "holdAt", "holdNote", "holdBy", "includedItems", "pendingPlanQty", "pendingQtyMonth", "pendingQtyAt", family, "autoCloseOff", "autoClosedAt", "mbKind", "sheetMonth", "sheetRow") VALUES (5, 'SF01/MO/16605', 'S01086-4', true, 'PRI', 'FG-SDMB-8421033', 'FG-SDMB-8421033', NULL, NULL, '908421033', 2, NULL, NULL, 'October 2026', 'open', 0, 0, 0, 0, NULL, NULL, '2026-11-19 18:49:52.165', '2026-11-19 18:49:52.165', false, 'October 2026', NULL, NULL, NULL, 'LV', 'CTMB', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'MB', false, NULL, NULL, NULL, NULL);
INSERT INTO public."MasterOrder" (id, mo, soi, urgent, customer, "fgCode", bom, kva, rating, "secItem", "planQty", "colorRal", remarks, source, status, "ospCF", "ospTC", "ospTN", "ospCB", "excludedItems", "closedAt", "createdAt", "updatedAt", priority, months, fins, "crcSize", sfm, line, product, "ospEncloser", "materialsRemarks", "holdAt", "holdNote", "holdBy", "includedItems", "pendingPlanQty", "pendingQtyMonth", "pendingQtyAt", family, "autoCloseOff", "autoClosedAt", "mbKind", "sheetMonth", "sheetRow") VALUES (6, 'SF01/MO/21108', 'S00474-56', true, 'PRI', 'FG-SDMB-8421035', 'FG-SDMB-8421035', NULL, NULL, '908421035', 2, NULL, NULL, 'October 2026', 'open', 0, 0, 0, 0, NULL, NULL, '2026-11-19 18:49:52.165', '2026-11-19 18:49:52.165', false, 'October 2026', NULL, NULL, NULL, 'LV', 'Remote MB', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'MB', false, NULL, NULL, NULL, NULL);
INSERT INTO public."MasterOrder" (id, mo, soi, urgent, customer, "fgCode", bom, kva, rating, "secItem", "planQty", "colorRal", remarks, source, status, "ospCF", "ospTC", "ospTN", "ospCB", "excludedItems", "closedAt", "createdAt", "updatedAt", priority, months, fins, "crcSize", sfm, line, product, "ospEncloser", "materialsRemarks", "holdAt", "holdNote", "holdBy", "includedItems", "pendingPlanQty", "pendingQtyMonth", "pendingQtyAt", family, "autoCloseOff", "autoClosedAt", "mbKind", "sheetMonth", "sheetRow") VALUES (7, 'SF01/MO/21017', 'Mix', false, 'SEC', 'FG-LV-B-DMB-000001', 'FG-LV-B-DMB-000001', NULL, NULL, '908421025', 1300, NULL, NULL, 'October 2026', 'open', 0, 0, 0, 0, NULL, NULL, '2026-11-19 18:49:52.165', '2026-11-19 18:49:52.165', false, 'October 2026', NULL, NULL, NULL, 'LV', 'SMB GI V2.1', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'MB', false, NULL, NULL, NULL, NULL);
INSERT INTO public."MasterOrder" (id, mo, soi, urgent, customer, "fgCode", bom, kva, rating, "secItem", "planQty", "colorRal", remarks, source, status, "ospCF", "ospTC", "ospTN", "ospCB", "excludedItems", "closedAt", "createdAt", "updatedAt", priority, months, fins, "crcSize", sfm, line, product, "ospEncloser", "materialsRemarks", "holdAt", "holdNote", "holdBy", "includedItems", "pendingPlanQty", "pendingQtyMonth", "pendingQtyAt", family, "autoCloseOff", "autoClosedAt", "mbKind", "sheetMonth", "sheetRow") VALUES (8, 'SF01/MO/14516', 'Repair', false, 'SEC', 'FG-RPR-SMB', 'FG-RPR-SMB', NULL, NULL, '908421025', 2000, NULL, NULL, 'October 2026', 'open', 0, 0, 0, 0, NULL, NULL, '2026-11-19 18:49:52.165', '2026-11-19 18:49:52.165', false, 'October 2026', NULL, NULL, NULL, 'LV', 'SMB Repair', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'MB', false, NULL, NULL, NULL, NULL);
INSERT INTO public."MasterOrder" (id, mo, soi, urgent, customer, "fgCode", bom, kva, rating, "secItem", "planQty", "colorRal", remarks, source, status, "ospCF", "ospTC", "ospTN", "ospCB", "excludedItems", "closedAt", "createdAt", "updatedAt", priority, months, fins, "crcSize", sfm, line, product, "ospEncloser", "materialsRemarks", "holdAt", "holdNote", "holdBy", "includedItems", "pendingPlanQty", "pendingQtyMonth", "pendingQtyAt", family, "autoCloseOff", "autoClosedAt", "mbKind", "sheetMonth", "sheetRow") VALUES (9, 'SF01/MO/21031', 'Mix', false, 'SEC', 'FG-LV-B-DMB-000002', 'FG-LV-B-DMB-000002', NULL, NULL, '908421031', 8320, NULL, NULL, 'October 2026', 'open', 0, 0, 0, 0, NULL, NULL, '2026-11-19 18:49:52.165', '2026-11-19 18:49:52.165', false, 'October 2026', NULL, NULL, NULL, 'LV', 'DMB GI V2.3', 8320, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'MB', false, NULL, NULL, NULL, NULL);
INSERT INTO public."MasterOrder" (id, mo, soi, urgent, customer, "fgCode", bom, kva, rating, "secItem", "planQty", "colorRal", remarks, source, status, "ospCF", "ospTC", "ospTN", "ospCB", "excludedItems", "closedAt", "createdAt", "updatedAt", priority, months, fins, "crcSize", sfm, line, product, "ospEncloser", "materialsRemarks", "holdAt", "holdNote", "holdBy", "includedItems", "pendingPlanQty", "pendingQtyMonth", "pendingQtyAt", family, "autoCloseOff", "autoClosedAt", "mbKind", "sheetMonth", "sheetRow") VALUES (10, 'SF01/MO/14515', 'Repair', false, 'SEC', 'FG-RPR-DMB', 'FG-RPR-DMB', NULL, NULL, '908421031', 203, NULL, NULL, 'October 2026', 'open', 0, 0, 0, 0, NULL, NULL, '2026-11-19 18:49:52.165', '2026-11-19 18:49:52.165', false, 'October 2026', NULL, NULL, NULL, 'LV', 'DMB Repair', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'MB', false, NULL, NULL, NULL, NULL);

--
-- Data for Name: MaterialImport; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: MaterialRevision; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: MaterialUsage; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: MoMaterialBom; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: MoMaterialBomLine; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: MoMaterialEntry; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: MoMaterialEntryLine; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: MoMaterialSpec; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: NestRun; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: NestRunPart; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: PhysicalStock; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: Plan; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: PlanOrder; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: PlanSchedule; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: PowderScrap; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: PowderScrapRevision; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: PushKeys; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: PushSubscription; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: QueueNote; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ReturnEntry; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: RunOrderEntry; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: Session; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: Settings; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."Settings" (id, "leadCut", "leadWeld", "capacityPerItem", "dailyTarget", "shiftShortH", "shiftLongH", "overtimeH", "machinePlanning", "nightOvertimeH", "aiRing", "aiRingLook", "nightRecordUntil", "recordWindows", "aiHeadTools") VALUES (1, 4, 1, 27, 27, 8, 8, 3, false, 3, NULL, NULL, '10:00', NULL, NULL);

--
-- Data for Name: SheetCutLog; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: ShiftEntry; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: SimScenario; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: StageCapacity; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."StageCapacity" (id, dept, "mhPerDay", "updatedAt") VALUES (1, 'Cut', 363, '2026-11-19 18:49:51.82');
INSERT INTO public."StageCapacity" (id, dept, "mhPerDay", "updatedAt") VALUES (2, 'Welding', 429, '2026-11-19 18:49:51.82');
INSERT INTO public."StageCapacity" (id, dept, "mhPerDay", "updatedAt") VALUES (3, 'ShotBlast', 44, '2026-11-19 18:49:51.82');
INSERT INTO public."StageCapacity" (id, dept, "mhPerDay", "updatedAt") VALUES (4, 'Painting', 319, '2026-11-19 18:49:51.82');

--
-- Data for Name: StdFgMap; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (1, 'FG10003', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (2, 'FG10003M11', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (3, 'FG10004', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (4, 'FG10005', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (5, 'FG10007', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (6, 'FG10008', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (7, 'FG10009', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (8, 'FG10010', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (9, 'FG10011', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (10, 'FG10012', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (11, 'FG10013', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (12, 'FG10014', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (13, 'FG10015', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (14, 'FG10016', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (15, 'FG10017', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (16, 'FG10018', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (17, 'FG10019', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (18, 'FG11001', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (19, 'FG11002', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (20, 'FG12001', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (21, 'FG12002', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (22, 'FG12003', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (23, 'FG12004', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (24, 'FG12005', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (25, 'FG12006', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (26, 'FG12007', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (27, 'FG12008', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (28, 'FG12009', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (29, 'FG12010', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (30, 'FG12011', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (31, 'FG12012', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (32, 'FG12013', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (33, 'FG12014', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (34, 'FG12015', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (35, 'FG34001', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (36, 'FG34002', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (37, 'FG40003', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (38, 'FG40005', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (39, 'FG40008', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (40, 'FG40009', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (41, 'FG40011', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (42, 'FG40015', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (43, 'FG44001', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (44, 'FG44002', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (45, 'FG44003', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (46, 'FG44004', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (47, 'FG44005', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (48, 'FG46005', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (49, 'FG47002', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (50, 'FG47003', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (51, 'FG60002', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (52, 'FG60007', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (53, 'FG60008', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (54, 'FG60009', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (55, 'FG60012', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (56, 'FG60013', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (57, 'FG60014', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (58, 'FG60015', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (59, 'FG60018', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (60, 'FG60021', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (61, 'FG63001M11', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (62, 'FG63007', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (63, 'FG63008', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (64, 'FG64001', 3000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (65, 'FG64002', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (66, 'FG64006', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (67, 'FG64009', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (68, 'FG64010', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (69, 'FG64015', 3000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (70, 'FG64016', 3000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (71, 'FG64017', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (72, 'FG64020', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (73, 'FG64021', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (74, 'FG65001M11', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (75, 'FG70001', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (76, 'FG70002', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (77, 'FG70005', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (78, 'FG70006', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (79, 'FG71002M11', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (80, 'FG71005', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (81, 'FG71006', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (82, 'FG71007M11', 2500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (83, 'FG71008', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (84, 'FG71009M11', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (85, 'FG71010M11', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (86, 'FG71016', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (87, 'FG71017', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (88, 'FG71018', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (89, 'FG71019', 4000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (90, 'FG71020', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (91, 'FG71021', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (92, 'FG71022', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (93, 'FG71023', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (94, 'FG71024', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (95, 'FG71025', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (96, 'FG71026', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (97, 'FG71027', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (98, 'FG71028', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (99, 'FG71029', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (100, 'FG71030', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (101, 'FG71031', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (102, 'FG71032', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (103, 'FG71033', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (104, 'FG71034', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (105, 'FG71035', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (106, 'FG71037', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (107, 'FG71038', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (108, 'FG71039', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (109, 'FG71040', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (110, 'FG71041', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (111, 'FG71042', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (112, 'FG72001', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (113, 'FG73001', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (114, 'FG73002', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (115, 'FG73003', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (116, 'FG73004', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (117, 'FG73005', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (118, 'FG73006', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (119, 'FG77003', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (120, 'FG77005', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (121, 'FG77006', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (122, 'FG77012', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (123, 'FG77013', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (124, 'FG77014', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (125, 'FG77015', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (126, 'FG77016', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (127, 'FG77017', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (128, 'FG77018', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (129, 'FG77024', 4000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (130, 'FG78001M11', 4000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (131, 'FG78003M11', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (132, 'FG78005', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (133, 'FG78005M12', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (134, 'FG78006', 2500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (135, 'FG78007', 2500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (136, 'FG78008', 3000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (137, 'FG78009', 4000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (138, 'FG78010', 4000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (139, 'FG78011', 4000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (140, 'FG78012', 3000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (141, 'FG78013', 3000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (142, 'FG78014', 2500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (143, 'FG78015', 3000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (144, 'FG78016', 3000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (145, 'FG78017', 2500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (146, 'FG78018', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (147, 'FG78019', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (148, 'FG79001M11', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (149, 'FG79002M11', 3000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (150, 'FG79003M11', 3000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (151, 'FG80001', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (152, 'FG81001', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (153, 'FG81003', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (154, 'FGPAS161303C00U00', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (155, 'FGPAS181203C01U00', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (156, 'FGPAS191203C00U00', 2500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (157, 'FGSAD091203L00X00', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (158, 'FGSAD141203L00X00', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (159, 'FGSAS091203L00X00', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (160, 'FGSAS141203L00X00', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (161, 'FGSAS141303L00X00', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (162, 'FGSAS161203L00X00', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (163, 'FGT10S1B2', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (164, 'FGT10S2A1', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (165, 'FGT10S3B2', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (166, 'FGT16S1A2', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (167, 'FGT1S2A2', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (168, 'FGT1S2C2', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (169, 'FGT1S2D1', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (170, 'FGT20S1A1', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (171, 'FGT3S1B1', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (172, 'FGT4S1A1', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (173, 'FGT5S1B2', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (174, 'FGT5S2B4', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (175, 'FGT5S3B1', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (176, 'FGT63S1A1', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (177, 'TX14001', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (178, 'TX14002', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (179, 'TX14003', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (180, 'TX14004', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (181, 'TX14005', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (182, 'TX14006', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (183, 'TX14007', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (184, 'TX14008', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (185, 'TX14010', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (186, 'TX14011', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (187, 'TX15001', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (188, 'TX17001', 300);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (189, 'TX17002', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (190, 'TX17003', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (191, 'TX17004', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (192, 'TX40002', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (193, 'TX44004', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (194, 'TX44005', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (195, 'TX75001', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (196, 'TX76002M11', 2500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (197, 'TX76003M11', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (198, 'TX77004M11', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (199, 'TX77007', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (200, 'TX77008', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (201, 'TX77009', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (202, 'TX77010', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (203, 'TX77011', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (204, 'TX77013', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (205, 'TX77017', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (206, 'TX77019', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (207, 'TX77020', 1500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (208, 'TX77023', 500);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (209, 'TX77025', 2000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (210, 'TX81002M11', 200);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (211, 'TX81003M11', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (212, 'TX81004', 100);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (213, 'TXT10S2E1', 1000);
INSERT INTO public."StdFgMap" (id, fg, kva) VALUES (214, 'TXT15S2E1', 1500);

--
-- Data for Name: StdTime; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."StdTime" (id, kva, "cutMh", "weldMh", "shbMh", "paintMh", "updatedAt") VALUES (1, 100, 5.634, 10.3, 1.31, 5.26, '2026-11-19 18:49:51.82');
INSERT INTO public."StdTime" (id, kva, "cutMh", "weldMh", "shbMh", "paintMh", "updatedAt") VALUES (2, 200, 5.634, 11.3, 1.31, 5.26, '2026-11-19 18:49:51.82');
INSERT INTO public."StdTime" (id, kva, "cutMh", "weldMh", "shbMh", "paintMh", "updatedAt") VALUES (3, 300, 6.29, 14, 1.31, 5.26, '2026-11-19 18:49:51.82');
INSERT INTO public."StdTime" (id, kva, "cutMh", "weldMh", "shbMh", "paintMh", "updatedAt") VALUES (4, 500, 8.34, 19.5, 1.61, 8.17, '2026-11-19 18:49:51.82');
INSERT INTO public."StdTime" (id, kva, "cutMh", "weldMh", "shbMh", "paintMh", "updatedAt") VALUES (5, 1000, 8.34, 21, 1.61, 8.17, '2026-11-19 18:49:51.82');
INSERT INTO public."StdTime" (id, kva, "cutMh", "weldMh", "shbMh", "paintMh", "updatedAt") VALUES (6, 1500, 8.34, 23, 1.61, 8.17, '2026-11-19 18:49:51.82');
INSERT INTO public."StdTime" (id, kva, "cutMh", "weldMh", "shbMh", "paintMh", "updatedAt") VALUES (7, 2000, 12.94, 25.68, 2.23, 8.17, '2026-11-19 18:49:51.82');
INSERT INTO public."StdTime" (id, kva, "cutMh", "weldMh", "shbMh", "paintMh", "updatedAt") VALUES (8, 2500, 13.924, 28.9, 2.23, 8.83, '2026-11-19 18:49:51.82');
INSERT INTO public."StdTime" (id, kva, "cutMh", "weldMh", "shbMh", "paintMh", "updatedAt") VALUES (9, 3000, 15.105, 32.754999999999995, 2.23, 8.83, '2026-11-19 18:49:51.82');
INSERT INTO public."StdTime" (id, kva, "cutMh", "weldMh", "shbMh", "paintMh", "updatedAt") VALUES (10, 4000, 15.105, 35.8, 2.23, 8.83, '2026-11-19 18:49:51.82');

--
-- Data for Name: Task; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: TaskAssignee; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: TaskRepeat; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: TaskTemplate; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: TaskUpdate; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: User; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: UserPref; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: Worker; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (1, 'Ohidul Faraji Eunus', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100058', 'Tank Full Welder', 'X', NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (2, 'Ahashad Miah Younus Miah', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100103', 'Tank Full Welder', 'C', NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (3, 'Mohammad Islam', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100133', 'Tank Full Welder', 'F', NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (5, 'Sanawwar Ali', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100196', 'Tank Full Welder', 'M', NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (7, 'Abdul Sohel Baig', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100236', 'Tank Full Welder', 'E', NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (8, 'Mohammad Juber Khan', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100285', 'Tank Full Welder', 'N', NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (9, 'Momen Miah Kazi Kuddus', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100334', 'Tank Full Welder', 'S', NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (12, 'Emon Miah', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100487', 'Tank Full Welder', 'H', NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (14, 'MD Foysal Miah', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100525', 'Welder Helper', 'P', NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (15, 'MD Salim Sarkar', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100613', 'Welder Helper', 'Q', NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (16, 'Anburragul', 'LeakTest', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '101067', 'CNC Machine Operator', NULL, NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (17, 'Gulam Rasul Mansuri', 'LeakTest', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '101232', 'Welder', NULL, NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (18, 'MD Azad Miah', 'PaintingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100498', 'Painter', NULL, NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (22, 'Mohammad Haseeb Suleman', 'PaintingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '101338', 'Painter', NULL, NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (25, 'Fernanjelo Siose', 'LaserCutLV', true, '2026-11-19 18:49:52.876', '2026-11-19 18:49:52.876', '101312', 'Machine Operator', NULL, NULL, 'S9');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (4, 'MD Razu', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100138', 'Tank Full Welder', 'K', NULL, 'S11');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (6, 'Noorul Hasan', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100197', 'Tank Full Welder', 'D', NULL, 'S11');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (10, 'Sohel Sheikh Babu Sheikh', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100378', 'Tank Full Welder', 'A', NULL, 'S11');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (11, 'MD Rony Mondol', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100423', 'Tank Full Welder', 'W', NULL, 'S11');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (13, 'Forhad Mahmud', 'WeldingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100496', 'Tank Full Welder', 'Z', NULL, 'S11');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (19, 'MD Masud Rana', 'PaintingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100590', 'Painting Helper', NULL, NULL, 'S11');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (20, 'MD Mujahid Molla', 'PaintingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100600', 'Painter Helper', NULL, NULL, 'S11');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (21, 'Emon Monshi', 'PaintingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '100609', 'Painter', NULL, NULL, 'S11');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (23, 'MD Kazi Jonayet', 'PaintingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '101339', 'Painter', NULL, NULL, 'S11');
INSERT INTO public."Worker" (id, name, depts, active, "createdAt", "updatedAt", "empId", "jobTitle", stamp, "vacationUntil", "usualShift") VALUES (24, 'Abu Obaida Rais Ahmad', 'PaintingTX', true, '2026-11-19 18:49:51.879', '2026-11-19 18:49:51.879', '101345', 'Painter', NULL, NULL, 'S11');

--
-- Data for Name: WorklistDateOverride; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: WorklistLineHide; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: WorklistMachine; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Data for Name: WorklistPush; Type: TABLE DATA; Schema: public; Owner: -
--

--
-- Name: AiAction_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiAction_id_seq"', 1, false);

--
-- Name: AiCheck_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiCheck_id_seq"', 1, false);

--
-- Name: AiConversation_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiConversation_id_seq"', 1, false);

--
-- Name: AiFeedback_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiFeedback_id_seq"', 1, false);

--
-- Name: AiFile_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiFile_id_seq"', 1, false);

--
-- Name: AiInboxItem_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiInboxItem_id_seq"', 1, false);

--
-- Name: AiJob_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiJob_id_seq"', 1, false);

--
-- Name: AiMemory_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiMemory_id_seq"', 1, false);

--
-- Name: AiMessage_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiMessage_id_seq"', 1, false);

--
-- Name: AiPlaybookEntry_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiPlaybookEntry_id_seq"', 1, false);

--
-- Name: AiPlaybookRevision_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiPlaybookRevision_id_seq"', 1, false);

--
-- Name: AiReportFormVersion_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiReportFormVersion_id_seq"', 1, false);

--
-- Name: AiReportVersion_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiReportVersion_id_seq"', 1, false);

--
-- Name: AiReport_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiReport_id_seq"', 1, false);

--
-- Name: AiStoreRevision_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiStoreRevision_id_seq"', 1, false);

--
-- Name: AiStoreRow_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiStoreRow_id_seq"', 1, false);

--
-- Name: AiStore_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiStore_id_seq"', 1, false);

--
-- Name: AiUsage_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AiUsage_id_seq"', 1, false);

--
-- Name: AppEvent_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AppEvent_id_seq"', 1, false);

--
-- Name: AuditLog_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AuditLog_id_seq"', 1, true);

--
-- Name: AutomationIdea_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AutomationIdea_id_seq"', 1, false);

--
-- Name: AutomationRun_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."AutomationRun_id_seq"', 1, false);

--
-- Name: Automation_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Automation_id_seq"', 1, false);

--
-- Name: CenterStdTime_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."CenterStdTime_id_seq"', 80, true);

--
-- Name: ChatGroupMember_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ChatGroupMember_id_seq"', 1, false);

--
-- Name: ChatGroup_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ChatGroup_id_seq"', 1, false);

--
-- Name: ChatMessageHide_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ChatMessageHide_id_seq"', 1, false);

--
-- Name: ChatMessage_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ChatMessage_id_seq"', 1, false);

--
-- Name: ChatReaction_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ChatReaction_id_seq"', 1, false);

--
-- Name: CloseoutEntry_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."CloseoutEntry_id_seq"', 1000000, false);

--
-- Name: CloseoutNote_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."CloseoutNote_id_seq"', 1000000, false);

--
-- Name: ConsumableCatalogueChange_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ConsumableCatalogueChange_id_seq"', 55, true);

--
-- Name: ConsumableIssueRevision_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ConsumableIssueRevision_id_seq"', 1, false);

--
-- Name: ConsumableIssue_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ConsumableIssue_id_seq"', 1, false);

--
-- Name: ConsumableItem_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ConsumableItem_id_seq"', 47, true);

--
-- Name: ConsumableLimit_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ConsumableLimit_id_seq"', 64, true);

--
-- Name: DeptDayHours_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."DeptDayHours_id_seq"', 1, false);

--
-- Name: FloorLayout_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."FloorLayout_id_seq"', 1, false);

--
-- Name: FloorReminder_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."FloorReminder_id_seq"', 1, false);

--
-- Name: HandoverEntry_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."HandoverEntry_id_seq"', 1, false);

--
-- Name: Holiday_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Holiday_id_seq"', 1, false);

--
-- Name: KpiSnapshot_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."KpiSnapshot_id_seq"', 1, false);

--
-- Name: LoginFailure_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."LoginFailure_id_seq"', 1, false);

--
-- Name: LvStdTime_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."LvStdTime_id_seq"', 26, true);

--
-- Name: MachineDowntime_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MachineDowntime_id_seq"', 1, false);

--
-- Name: MachineItemTime_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MachineItemTime_id_seq"', 1, false);

--
-- Name: MachineRule_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MachineRule_id_seq"', 1, false);

--
-- Name: Machine_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Machine_id_seq"', 17, true);

--
-- Name: ManualJobPart_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ManualJobPart_id_seq"', 1, false);

--
-- Name: ManualJob_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ManualJob_id_seq"', 1, false);

--
-- Name: MasterOrder_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MasterOrder_id_seq"', 10, true);

--
-- Name: MaterialImport_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MaterialImport_id_seq"', 1, false);

--
-- Name: MaterialRevision_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MaterialRevision_id_seq"', 1, false);

--
-- Name: MaterialUsage_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MaterialUsage_id_seq"', 1, false);

--
-- Name: MoMaterialBomLine_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MoMaterialBomLine_id_seq"', 1, false);

--
-- Name: MoMaterialBom_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MoMaterialBom_id_seq"', 1, false);

--
-- Name: MoMaterialEntryLine_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MoMaterialEntryLine_id_seq"', 1, false);

--
-- Name: MoMaterialEntry_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MoMaterialEntry_id_seq"', 1, false);

--
-- Name: MoMaterialSpec_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."MoMaterialSpec_id_seq"', 1, false);

--
-- Name: NestRunPart_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."NestRunPart_id_seq"', 1, false);

--
-- Name: NestRun_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."NestRun_id_seq"', 1, false);

--
-- Name: PhysicalStock_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."PhysicalStock_id_seq"', 1, false);

--
-- Name: PlanOrder_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."PlanOrder_id_seq"', 1, false);

--
-- Name: PlanSchedule_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."PlanSchedule_id_seq"', 1, false);

--
-- Name: PowderScrapRevision_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."PowderScrapRevision_id_seq"', 1, false);

--
-- Name: PowderScrap_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."PowderScrap_id_seq"', 1, false);

--
-- Name: PushSubscription_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."PushSubscription_id_seq"', 1, false);

--
-- Name: QueueNote_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."QueueNote_id_seq"', 1, false);

--
-- Name: ReturnEntry_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ReturnEntry_id_seq"', 1, false);

--
-- Name: RunOrderEntry_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."RunOrderEntry_id_seq"', 1, false);

--
-- Name: SheetCutLog_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."SheetCutLog_id_seq"', 1, false);

--
-- Name: ShiftEntry_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ShiftEntry_id_seq"', 1, false);

--
-- Name: SimScenario_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."SimScenario_id_seq"', 1, false);

--
-- Name: StageCapacity_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."StageCapacity_id_seq"', 4, true);

--
-- Name: StdFgMap_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."StdFgMap_id_seq"', 214, true);

--
-- Name: StdTime_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."StdTime_id_seq"', 10, true);

--
-- Name: TaskAssignee_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."TaskAssignee_id_seq"', 1, false);

--
-- Name: TaskRepeat_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."TaskRepeat_id_seq"', 1, false);

--
-- Name: TaskTemplate_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."TaskTemplate_id_seq"', 1, false);

--
-- Name: TaskUpdate_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."TaskUpdate_id_seq"', 1, false);

--
-- Name: Task_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Task_id_seq"', 1, false);

--
-- Name: UserPref_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."UserPref_id_seq"', 1, false);

--
-- Name: User_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."User_id_seq"', 1, false);

--
-- Name: Worker_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Worker_id_seq"', 25, true);

--
-- Name: WorklistDateOverride_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."WorklistDateOverride_id_seq"', 1, false);

--
-- Name: WorklistLineHide_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."WorklistLineHide_id_seq"', 1, false);

--
-- Name: WorklistMachine_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."WorklistMachine_id_seq"', 1, false);

--
-- Name: WorklistPush_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."WorklistPush_id_seq"', 1, false);

--
-- Name: AiAccess AiAccess_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiAccess"
    ADD CONSTRAINT "AiAccess_pkey" PRIMARY KEY ("userId");

--
-- Name: AiAction AiAction_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiAction"
    ADD CONSTRAINT "AiAction_pkey" PRIMARY KEY (id);

--
-- Name: AiCheck AiCheck_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiCheck"
    ADD CONSTRAINT "AiCheck_pkey" PRIMARY KEY (id);

--
-- Name: AiConversation AiConversation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiConversation"
    ADD CONSTRAINT "AiConversation_pkey" PRIMARY KEY (id);

--
-- Name: AiFeedback AiFeedback_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiFeedback"
    ADD CONSTRAINT "AiFeedback_pkey" PRIMARY KEY (id);

--
-- Name: AiFile AiFile_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiFile"
    ADD CONSTRAINT "AiFile_pkey" PRIMARY KEY (id);

--
-- Name: AiInboxItem AiInboxItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiInboxItem"
    ADD CONSTRAINT "AiInboxItem_pkey" PRIMARY KEY (id);

--
-- Name: AiJob AiJob_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiJob"
    ADD CONSTRAINT "AiJob_pkey" PRIMARY KEY (id);

--
-- Name: AiMemory AiMemory_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiMemory"
    ADD CONSTRAINT "AiMemory_pkey" PRIMARY KEY (id);

--
-- Name: AiMessage AiMessage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiMessage"
    ADD CONSTRAINT "AiMessage_pkey" PRIMARY KEY (id);

--
-- Name: AiPlaybookEntry AiPlaybookEntry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiPlaybookEntry"
    ADD CONSTRAINT "AiPlaybookEntry_pkey" PRIMARY KEY (id);

--
-- Name: AiPlaybookRevision AiPlaybookRevision_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiPlaybookRevision"
    ADD CONSTRAINT "AiPlaybookRevision_pkey" PRIMARY KEY (id);

--
-- Name: AiReportFormVersion AiReportFormVersion_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReportFormVersion"
    ADD CONSTRAINT "AiReportFormVersion_pkey" PRIMARY KEY (id);

--
-- Name: AiReportForm AiReportForm_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReportForm"
    ADD CONSTRAINT "AiReportForm_pkey" PRIMARY KEY ("reportId");

--
-- Name: AiReportVersion AiReportVersion_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReportVersion"
    ADD CONSTRAINT "AiReportVersion_pkey" PRIMARY KEY (id);

--
-- Name: AiReport AiReport_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReport"
    ADD CONSTRAINT "AiReport_pkey" PRIMARY KEY (id);

--
-- Name: AiSettings AiSettings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiSettings"
    ADD CONSTRAINT "AiSettings_pkey" PRIMARY KEY (id);

--
-- Name: AiStoreRevision AiStoreRevision_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiStoreRevision"
    ADD CONSTRAINT "AiStoreRevision_pkey" PRIMARY KEY (id);

--
-- Name: AiStoreRow AiStoreRow_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiStoreRow"
    ADD CONSTRAINT "AiStoreRow_pkey" PRIMARY KEY (id);

--
-- Name: AiStore AiStore_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiStore"
    ADD CONSTRAINT "AiStore_pkey" PRIMARY KEY (id);

--
-- Name: AiUsage AiUsage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiUsage"
    ADD CONSTRAINT "AiUsage_pkey" PRIMARY KEY (id);

--
-- Name: AppEvent AppEvent_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AppEvent"
    ADD CONSTRAINT "AppEvent_pkey" PRIMARY KEY (id);

--
-- Name: AuditLog AuditLog_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AuditLog"
    ADD CONSTRAINT "AuditLog_pkey" PRIMARY KEY (id);

--
-- Name: AutomationIdea AutomationIdea_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AutomationIdea"
    ADD CONSTRAINT "AutomationIdea_pkey" PRIMARY KEY (id);

--
-- Name: AutomationRun AutomationRun_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AutomationRun"
    ADD CONSTRAINT "AutomationRun_pkey" PRIMARY KEY (id);

--
-- Name: Automation Automation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Automation"
    ADD CONSTRAINT "Automation_pkey" PRIMARY KEY (id);

--
-- Name: CenterStdTime CenterStdTime_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CenterStdTime"
    ADD CONSTRAINT "CenterStdTime_pkey" PRIMARY KEY (id);

--
-- Name: ChatGroupMember ChatGroupMember_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatGroupMember"
    ADD CONSTRAINT "ChatGroupMember_pkey" PRIMARY KEY (id);

--
-- Name: ChatGroup ChatGroup_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatGroup"
    ADD CONSTRAINT "ChatGroup_pkey" PRIMARY KEY (id);

--
-- Name: ChatMessageHide ChatMessageHide_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatMessageHide"
    ADD CONSTRAINT "ChatMessageHide_pkey" PRIMARY KEY (id);

--
-- Name: ChatMessage ChatMessage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatMessage"
    ADD CONSTRAINT "ChatMessage_pkey" PRIMARY KEY (id);

--
-- Name: ChatReaction ChatReaction_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatReaction"
    ADD CONSTRAINT "ChatReaction_pkey" PRIMARY KEY (id);

--
-- Name: CloseoutEntry CloseoutEntry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CloseoutEntry"
    ADD CONSTRAINT "CloseoutEntry_pkey" PRIMARY KEY (id);

--
-- Name: CloseoutNote CloseoutNote_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CloseoutNote"
    ADD CONSTRAINT "CloseoutNote_pkey" PRIMARY KEY (id);

--
-- Name: ConsumableCatalogueChange ConsumableCatalogueChange_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableCatalogueChange"
    ADD CONSTRAINT "ConsumableCatalogueChange_pkey" PRIMARY KEY (id);

--
-- Name: ConsumableHeadcount ConsumableHeadcount_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableHeadcount"
    ADD CONSTRAINT "ConsumableHeadcount_pkey" PRIMARY KEY (month, department);

--
-- Name: ConsumableIssueRecipient ConsumableIssueRecipient_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssueRecipient"
    ADD CONSTRAINT "ConsumableIssueRecipient_pkey" PRIMARY KEY ("issueId", "workerId");

--
-- Name: ConsumableIssueRevision ConsumableIssueRevision_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssueRevision"
    ADD CONSTRAINT "ConsumableIssueRevision_pkey" PRIMARY KEY (id);

--
-- Name: ConsumableIssue ConsumableIssue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssue"
    ADD CONSTRAINT "ConsumableIssue_pkey" PRIMARY KEY (id);

--
-- Name: ConsumableItem ConsumableItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableItem"
    ADD CONSTRAINT "ConsumableItem_pkey" PRIMARY KEY (id);

--
-- Name: ConsumableLimit ConsumableLimit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableLimit"
    ADD CONSTRAINT "ConsumableLimit_pkey" PRIMARY KEY (id);

--
-- Name: DashboardLayout DashboardLayout_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DashboardLayout"
    ADD CONSTRAINT "DashboardLayout_pkey" PRIMARY KEY (page);

--
-- Name: DeptDayHours DeptDayHours_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeptDayHours"
    ADD CONSTRAINT "DeptDayHours_pkey" PRIMARY KEY (id);

--
-- Name: FloorLayout FloorLayout_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FloorLayout"
    ADD CONSTRAINT "FloorLayout_pkey" PRIMARY KEY (id);

--
-- Name: FloorReminder FloorReminder_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FloorReminder"
    ADD CONSTRAINT "FloorReminder_pkey" PRIMARY KEY (id);

--
-- Name: HandoverEntry HandoverEntry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."HandoverEntry"
    ADD CONSTRAINT "HandoverEntry_pkey" PRIMARY KEY (id);

--
-- Name: Holiday Holiday_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Holiday"
    ADD CONSTRAINT "Holiday_pkey" PRIMARY KEY (id);

--
-- Name: KpiSnapshot KpiSnapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."KpiSnapshot"
    ADD CONSTRAINT "KpiSnapshot_pkey" PRIMARY KEY (id);

--
-- Name: LoginFailure LoginFailure_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."LoginFailure"
    ADD CONSTRAINT "LoginFailure_pkey" PRIMARY KEY (id);

--
-- Name: LvStdTime LvStdTime_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."LvStdTime"
    ADD CONSTRAINT "LvStdTime_pkey" PRIMARY KEY (id);

--
-- Name: MachineDowntime MachineDowntime_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MachineDowntime"
    ADD CONSTRAINT "MachineDowntime_pkey" PRIMARY KEY (id);

--
-- Name: MachineItemTime MachineItemTime_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MachineItemTime"
    ADD CONSTRAINT "MachineItemTime_pkey" PRIMARY KEY (id);

--
-- Name: MachineRule MachineRule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MachineRule"
    ADD CONSTRAINT "MachineRule_pkey" PRIMARY KEY (id);

--
-- Name: Machine Machine_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Machine"
    ADD CONSTRAINT "Machine_pkey" PRIMARY KEY (id);

--
-- Name: ManualJobPart ManualJobPart_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ManualJobPart"
    ADD CONSTRAINT "ManualJobPart_pkey" PRIMARY KEY (id);

--
-- Name: ManualJob ManualJob_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ManualJob"
    ADD CONSTRAINT "ManualJob_pkey" PRIMARY KEY (id);

--
-- Name: MasterOrder MasterOrder_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MasterOrder"
    ADD CONSTRAINT "MasterOrder_pkey" PRIMARY KEY (id);

--
-- Name: MaterialImport MaterialImport_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MaterialImport"
    ADD CONSTRAINT "MaterialImport_pkey" PRIMARY KEY (id);

--
-- Name: MaterialRevision MaterialRevision_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MaterialRevision"
    ADD CONSTRAINT "MaterialRevision_pkey" PRIMARY KEY (id);

--
-- Name: MaterialUsage MaterialUsage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MaterialUsage"
    ADD CONSTRAINT "MaterialUsage_pkey" PRIMARY KEY (id);

--
-- Name: MoMaterialBomLine MoMaterialBomLine_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialBomLine"
    ADD CONSTRAINT "MoMaterialBomLine_pkey" PRIMARY KEY (id);

--
-- Name: MoMaterialBom MoMaterialBom_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialBom"
    ADD CONSTRAINT "MoMaterialBom_pkey" PRIMARY KEY (id);

--
-- Name: MoMaterialEntryLine MoMaterialEntryLine_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialEntryLine"
    ADD CONSTRAINT "MoMaterialEntryLine_pkey" PRIMARY KEY (id);

--
-- Name: MoMaterialEntry MoMaterialEntry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialEntry"
    ADD CONSTRAINT "MoMaterialEntry_pkey" PRIMARY KEY (id);

--
-- Name: MoMaterialSpec MoMaterialSpec_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialSpec"
    ADD CONSTRAINT "MoMaterialSpec_pkey" PRIMARY KEY (id);

--
-- Name: NestRunPart NestRunPart_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."NestRunPart"
    ADD CONSTRAINT "NestRunPart_pkey" PRIMARY KEY (id);

--
-- Name: NestRun NestRun_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."NestRun"
    ADD CONSTRAINT "NestRun_pkey" PRIMARY KEY (id);

--
-- Name: PhysicalStock PhysicalStock_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PhysicalStock"
    ADD CONSTRAINT "PhysicalStock_pkey" PRIMARY KEY (id);

--
-- Name: PlanOrder PlanOrder_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PlanOrder"
    ADD CONSTRAINT "PlanOrder_pkey" PRIMARY KEY (id);

--
-- Name: PlanSchedule PlanSchedule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PlanSchedule"
    ADD CONSTRAINT "PlanSchedule_pkey" PRIMARY KEY (id);

--
-- Name: Plan Plan_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Plan"
    ADD CONSTRAINT "Plan_pkey" PRIMARY KEY ("planNo");

--
-- Name: PowderScrapRevision PowderScrapRevision_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PowderScrapRevision"
    ADD CONSTRAINT "PowderScrapRevision_pkey" PRIMARY KEY (id);

--
-- Name: PowderScrap PowderScrap_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PowderScrap"
    ADD CONSTRAINT "PowderScrap_pkey" PRIMARY KEY (id);

--
-- Name: PushKeys PushKeys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PushKeys"
    ADD CONSTRAINT "PushKeys_pkey" PRIMARY KEY (id);

--
-- Name: PushSubscription PushSubscription_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PushSubscription"
    ADD CONSTRAINT "PushSubscription_pkey" PRIMARY KEY (id);

--
-- Name: QueueNote QueueNote_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."QueueNote"
    ADD CONSTRAINT "QueueNote_pkey" PRIMARY KEY (id);

--
-- Name: ReturnEntry ReturnEntry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ReturnEntry"
    ADD CONSTRAINT "ReturnEntry_pkey" PRIMARY KEY (id);

--
-- Name: RunOrderEntry RunOrderEntry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RunOrderEntry"
    ADD CONSTRAINT "RunOrderEntry_pkey" PRIMARY KEY (id);

--
-- Name: Session Session_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Session"
    ADD CONSTRAINT "Session_pkey" PRIMARY KEY (id);

--
-- Name: Settings Settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Settings"
    ADD CONSTRAINT "Settings_pkey" PRIMARY KEY (id);

--
-- Name: SheetCutLog SheetCutLog_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SheetCutLog"
    ADD CONSTRAINT "SheetCutLog_pkey" PRIMARY KEY (id);

--
-- Name: ShiftEntry ShiftEntry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ShiftEntry"
    ADD CONSTRAINT "ShiftEntry_pkey" PRIMARY KEY (id);

--
-- Name: SimScenario SimScenario_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SimScenario"
    ADD CONSTRAINT "SimScenario_pkey" PRIMARY KEY (id);

--
-- Name: StageCapacity StageCapacity_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StageCapacity"
    ADD CONSTRAINT "StageCapacity_pkey" PRIMARY KEY (id);

--
-- Name: StdFgMap StdFgMap_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StdFgMap"
    ADD CONSTRAINT "StdFgMap_pkey" PRIMARY KEY (id);

--
-- Name: StdTime StdTime_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StdTime"
    ADD CONSTRAINT "StdTime_pkey" PRIMARY KEY (id);

--
-- Name: TaskAssignee TaskAssignee_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskAssignee"
    ADD CONSTRAINT "TaskAssignee_pkey" PRIMARY KEY (id);

--
-- Name: TaskRepeat TaskRepeat_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskRepeat"
    ADD CONSTRAINT "TaskRepeat_pkey" PRIMARY KEY (id);

--
-- Name: TaskTemplate TaskTemplate_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskTemplate"
    ADD CONSTRAINT "TaskTemplate_pkey" PRIMARY KEY (id);

--
-- Name: TaskUpdate TaskUpdate_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskUpdate"
    ADD CONSTRAINT "TaskUpdate_pkey" PRIMARY KEY (id);

--
-- Name: Task Task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Task"
    ADD CONSTRAINT "Task_pkey" PRIMARY KEY (id);

--
-- Name: UserPref UserPref_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserPref"
    ADD CONSTRAINT "UserPref_pkey" PRIMARY KEY (id);

--
-- Name: User User_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."User"
    ADD CONSTRAINT "User_pkey" PRIMARY KEY (id);

--
-- Name: Worker Worker_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Worker"
    ADD CONSTRAINT "Worker_pkey" PRIMARY KEY (id);

--
-- Name: WorklistDateOverride WorklistDateOverride_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WorklistDateOverride"
    ADD CONSTRAINT "WorklistDateOverride_pkey" PRIMARY KEY (id);

--
-- Name: WorklistLineHide WorklistLineHide_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WorklistLineHide"
    ADD CONSTRAINT "WorklistLineHide_pkey" PRIMARY KEY (id);

--
-- Name: WorklistMachine WorklistMachine_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WorklistMachine"
    ADD CONSTRAINT "WorklistMachine_pkey" PRIMARY KEY (id);

--
-- Name: WorklistPush WorklistPush_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WorklistPush"
    ADD CONSTRAINT "WorklistPush_pkey" PRIMARY KEY (id);

--
-- Name: AiAction_automationId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiAction_automationId_idx" ON public."AiAction" USING btree ("automationId");

--
-- Name: AiAction_conversationId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiAction_conversationId_idx" ON public."AiAction" USING btree ("conversationId");

--
-- Name: AiAction_status_expiresAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiAction_status_expiresAt_idx" ON public."AiAction" USING btree (status, "expiresAt");

--
-- Name: AiAction_userId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiAction_userId_createdAt_idx" ON public."AiAction" USING btree ("userId", "createdAt");

--
-- Name: AiCheck_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiCheck_active_idx" ON public."AiCheck" USING btree (active);

--
-- Name: AiConversation_userId_updatedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiConversation_userId_updatedAt_idx" ON public."AiConversation" USING btree ("userId", "updatedAt");

--
-- Name: AiFeedback_conversationId_turn_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "AiFeedback_conversationId_turn_key" ON public."AiFeedback" USING btree ("conversationId", turn);

--
-- Name: AiFeedback_status_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiFeedback_status_createdAt_idx" ON public."AiFeedback" USING btree (status, "createdAt");

--
-- Name: AiFile_conversationId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiFile_conversationId_idx" ON public."AiFile" USING btree ("conversationId");

--
-- Name: AiFile_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiFile_createdAt_idx" ON public."AiFile" USING btree ("createdAt");

--
-- Name: AiFile_userId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiFile_userId_createdAt_idx" ON public."AiFile" USING btree ("userId", "createdAt");

--
-- Name: AiInboxItem_fileIds_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiInboxItem_fileIds_idx" ON public."AiInboxItem" USING gin ("fileIds");

--
-- Name: AiInboxItem_reminderId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiInboxItem_reminderId_idx" ON public."AiInboxItem" USING btree ("reminderId");

--
-- Name: AiInboxItem_taskId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiInboxItem_taskId_idx" ON public."AiInboxItem" USING btree ("taskId");

--
-- Name: AiInboxItem_userId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiInboxItem_userId_createdAt_idx" ON public."AiInboxItem" USING btree ("userId", "createdAt");

--
-- Name: AiInboxItem_userId_readAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiInboxItem_userId_readAt_idx" ON public."AiInboxItem" USING btree ("userId", "readAt");

--
-- Name: AiJob_status_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiJob_status_createdAt_idx" ON public."AiJob" USING btree (status, "createdAt");

--
-- Name: AiJob_userId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiJob_userId_createdAt_idx" ON public."AiJob" USING btree ("userId", "createdAt");

--
-- Name: AiMemory_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiMemory_userId_idx" ON public."AiMemory" USING btree ("userId");

--
-- Name: AiMessage_conversationId_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiMessage_conversationId_id_idx" ON public."AiMessage" USING btree ("conversationId", id);

--
-- Name: AiPlaybookEntry_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiPlaybookEntry_active_idx" ON public."AiPlaybookEntry" USING btree (active);

--
-- Name: AiPlaybookRevision_entryId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiPlaybookRevision_entryId_idx" ON public."AiPlaybookRevision" USING btree ("entryId");

--
-- Name: AiReportFormVersion_reportId_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiReportFormVersion_reportId_id_idx" ON public."AiReportFormVersion" USING btree ("reportId", id);

--
-- Name: AiReportVersion_reportId_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiReportVersion_reportId_id_idx" ON public."AiReportVersion" USING btree ("reportId", id);

--
-- Name: AiReport_shared_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiReport_shared_idx" ON public."AiReport" USING btree (shared);

--
-- Name: AiReport_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiReport_userId_idx" ON public."AiReport" USING btree ("userId");

--
-- Name: AiStoreRevision_storeId_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiStoreRevision_storeId_at_idx" ON public."AiStoreRevision" USING btree ("storeId", at);

--
-- Name: AiStoreRow_storeId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiStoreRow_storeId_idx" ON public."AiStoreRow" USING btree ("storeId");

--
-- Name: AiStore_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "AiStore_name_key" ON public."AiStore" USING btree (name);

--
-- Name: AiUsage_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiUsage_at_idx" ON public."AiUsage" USING btree (at);

--
-- Name: AiUsage_conversationId_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiUsage_conversationId_id_idx" ON public."AiUsage" USING btree ("conversationId", id);

--
-- Name: AiUsage_userId_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiUsage_userId_at_idx" ON public."AiUsage" USING btree ("userId", at);

--
-- Name: AppEvent_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AppEvent_at_idx" ON public."AppEvent" USING btree (at);

--
-- Name: AppEvent_type_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AppEvent_type_at_idx" ON public."AppEvent" USING btree (type, at);

--
-- Name: AuditLog_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AuditLog_at_idx" ON public."AuditLog" USING btree (at);

--
-- Name: AuditLog_subject_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AuditLog_subject_at_idx" ON public."AuditLog" USING btree (subject, at);

--
-- Name: AuditLog_table_rowId_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AuditLog_table_rowId_at_idx" ON public."AuditLog" USING btree ("table", "rowId", at);

--
-- Name: AutomationIdea_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AutomationIdea_createdAt_idx" ON public."AutomationIdea" USING btree ("createdAt");

--
-- Name: AutomationRun_automationId_startedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AutomationRun_automationId_startedAt_idx" ON public."AutomationRun" USING btree ("automationId", "startedAt");

--
-- Name: Automation_enabled_nextRunAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Automation_enabled_nextRunAt_idx" ON public."Automation" USING btree (enabled, "nextRunAt");

--
-- Name: Automation_ownerId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Automation_ownerId_idx" ON public."Automation" USING btree ("ownerId");

--
-- Name: CenterStdTime_kva_item_center_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "CenterStdTime_kva_item_center_key" ON public."CenterStdTime" USING btree (kva, item, center);

--
-- Name: ChatGroupMember_groupId_userId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "ChatGroupMember_groupId_userId_key" ON public."ChatGroupMember" USING btree ("groupId", "userId");

--
-- Name: ChatGroupMember_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ChatGroupMember_userId_idx" ON public."ChatGroupMember" USING btree ("userId");

--
-- Name: ChatMessageHide_messageId_userId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "ChatMessageHide_messageId_userId_key" ON public."ChatMessageHide" USING btree ("messageId", "userId");

--
-- Name: ChatMessage_fromId_toId_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ChatMessage_fromId_toId_id_idx" ON public."ChatMessage" USING btree ("fromId", "toId", id);

--
-- Name: ChatMessage_groupId_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ChatMessage_groupId_id_idx" ON public."ChatMessage" USING btree ("groupId", id);

--
-- Name: ChatMessage_replyToId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ChatMessage_replyToId_idx" ON public."ChatMessage" USING btree ("replyToId");

--
-- Name: ChatMessage_toId_readAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ChatMessage_toId_readAt_idx" ON public."ChatMessage" USING btree ("toId", "readAt");

--
-- Name: ChatReaction_messageId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ChatReaction_messageId_idx" ON public."ChatReaction" USING btree ("messageId");

--
-- Name: ChatReaction_messageId_userId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "ChatReaction_messageId_userId_key" ON public."ChatReaction" USING btree ("messageId", "userId");

--
-- Name: CloseoutEntry_closeoutMo_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CloseoutEntry_closeoutMo_idx" ON public."CloseoutEntry" USING btree ("closeoutMo");

--
-- Name: CloseoutEntry_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CloseoutEntry_date_idx" ON public."CloseoutEntry" USING btree (date);

--
-- Name: CloseoutEntry_doneAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CloseoutEntry_doneAt_idx" ON public."CloseoutEntry" USING btree ("doneAt");

--
-- Name: CloseoutEntry_ledgerId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "CloseoutEntry_ledgerId_key" ON public."CloseoutEntry" USING btree ("ledgerId");

--
-- Name: CloseoutEntry_line_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CloseoutEntry_line_idx" ON public."CloseoutEntry" USING btree (line);

--
-- Name: CloseoutEntry_orderMo_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CloseoutEntry_orderMo_idx" ON public."CloseoutEntry" USING btree ("orderMo");

--
-- Name: CloseoutEntry_skidOfId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CloseoutEntry_skidOfId_idx" ON public."CloseoutEntry" USING btree ("skidOfId");

--
-- Name: CloseoutEntry_splitFromId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CloseoutEntry_splitFromId_idx" ON public."CloseoutEntry" USING btree ("splitFromId");

--
-- Name: CloseoutNote_entryId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CloseoutNote_entryId_idx" ON public."CloseoutNote" USING btree ("entryId");

--
-- Name: ConsumableCatalogueChange_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableCatalogueChange_at_idx" ON public."ConsumableCatalogueChange" USING btree (at);

--
-- Name: ConsumableCatalogueChange_itemId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableCatalogueChange_itemId_idx" ON public."ConsumableCatalogueChange" USING btree ("itemId");

--
-- Name: ConsumableIssueRecipient_workerId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableIssueRecipient_workerId_idx" ON public."ConsumableIssueRecipient" USING btree ("workerId");

--
-- Name: ConsumableIssueRevision_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableIssueRevision_at_idx" ON public."ConsumableIssueRevision" USING btree (at);

--
-- Name: ConsumableIssueRevision_issueId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableIssueRevision_issueId_idx" ON public."ConsumableIssueRevision" USING btree ("issueId");

--
-- Name: ConsumableIssue_deletedAt_issuedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableIssue_deletedAt_issuedAt_idx" ON public."ConsumableIssue" USING btree ("deletedAt", "issuedAt");

--
-- Name: ConsumableIssue_department_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableIssue_department_idx" ON public."ConsumableIssue" USING btree (department);

--
-- Name: ConsumableIssue_itemId_issuedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableIssue_itemId_issuedAt_idx" ON public."ConsumableIssue" USING btree ("itemId", "issuedAt");

--
-- Name: ConsumableIssue_recordedById_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableIssue_recordedById_idx" ON public."ConsumableIssue" USING btree ("recordedById");

--
-- Name: ConsumableIssue_workerId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableIssue_workerId_idx" ON public."ConsumableIssue" USING btree ("workerId");

--
-- Name: ConsumableItem_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableItem_active_idx" ON public."ConsumableItem" USING btree (active);

--
-- Name: ConsumableItem_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "ConsumableItem_code_key" ON public."ConsumableItem" USING btree (code);

--
-- Name: ConsumableItem_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "ConsumableItem_name_key" ON public."ConsumableItem" USING btree (name);

--
-- Name: ConsumableLimit_itemId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConsumableLimit_itemId_idx" ON public."ConsumableLimit" USING btree ("itemId");

--
-- Name: DeptDayHours_date_dept_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "DeptDayHours_date_dept_key" ON public."DeptDayHours" USING btree (date, dept);

--
-- Name: FloorLayout_dept_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "FloorLayout_dept_key" ON public."FloorLayout" USING btree (dept);

--
-- Name: FloorReminder_line_fromDept_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "FloorReminder_line_fromDept_createdAt_idx" ON public."FloorReminder" USING btree (line, "fromDept", "createdAt");

--
-- Name: FloorReminder_status_line_toDept_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "FloorReminder_status_line_toDept_idx" ON public."FloorReminder" USING btree (status, line, "toDept");

--
-- Name: HandoverEntry_bom_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "HandoverEntry_bom_idx" ON public."HandoverEntry" USING btree (bom);

--
-- Name: HandoverEntry_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "HandoverEntry_date_idx" ON public."HandoverEntry" USING btree (date);

--
-- Name: HandoverEntry_dept_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "HandoverEntry_dept_idx" ON public."HandoverEntry" USING btree (dept);

--
-- Name: HandoverEntry_machineId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "HandoverEntry_machineId_idx" ON public."HandoverEntry" USING btree ("machineId");

--
-- Name: HandoverEntry_mo_item_dept_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "HandoverEntry_mo_item_dept_idx" ON public."HandoverEntry" USING btree (mo, item, dept);

--
-- Name: HandoverEntry_planNo_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "HandoverEntry_planNo_idx" ON public."HandoverEntry" USING btree ("planNo");

--
-- Name: Holiday_date_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Holiday_date_key" ON public."Holiday" USING btree (date);

--
-- Name: KpiSnapshot_date_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "KpiSnapshot_date_key" ON public."KpiSnapshot" USING btree (date);

--
-- Name: LoginFailure_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "LoginFailure_at_idx" ON public."LoginFailure" USING btree (at);

--
-- Name: LoginFailure_email_ip_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "LoginFailure_email_ip_at_idx" ON public."LoginFailure" USING btree (email, ip, at);

--
-- Name: LoginFailure_ip_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "LoginFailure_ip_at_idx" ON public."LoginFailure" USING btree (ip, at);

--
-- Name: LvStdTime_fg_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "LvStdTime_fg_key" ON public."LvStdTime" USING btree (fg);

--
-- Name: MachineDowntime_customDept_customName_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MachineDowntime_customDept_customName_date_idx" ON public."MachineDowntime" USING btree ("customDept", "customName", date);

--
-- Name: MachineDowntime_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MachineDowntime_date_idx" ON public."MachineDowntime" USING btree (date);

--
-- Name: MachineDowntime_isOpen_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MachineDowntime_isOpen_date_idx" ON public."MachineDowntime" USING btree ("isOpen", date);

--
-- Name: MachineDowntime_machineId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MachineDowntime_machineId_idx" ON public."MachineDowntime" USING btree ("machineId");

--
-- Name: MachineItemTime_machineId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MachineItemTime_machineId_idx" ON public."MachineItemTime" USING btree ("machineId");

--
-- Name: MachineItemTime_machineId_item_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "MachineItemTime_machineId_item_key" ON public."MachineItemTime" USING btree ("machineId", item);

--
-- Name: MachineRule_machineId_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MachineRule_machineId_active_idx" ON public."MachineRule" USING btree ("machineId", active);

--
-- Name: Machine_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Machine_code_key" ON public."Machine" USING btree (code);

--
-- Name: Machine_dept_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Machine_dept_idx" ON public."Machine" USING btree (dept);

--
-- Name: ManualJobPart_bom_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ManualJobPart_bom_idx" ON public."ManualJobPart" USING btree (bom);

--
-- Name: ManualJobPart_jobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ManualJobPart_jobId_idx" ON public."ManualJobPart" USING btree ("jobId");

--
-- Name: ManualJob_dept_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ManualJob_dept_idx" ON public."ManualJob" USING btree (dept);

--
-- Name: ManualJob_machineId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ManualJob_machineId_idx" ON public."ManualJob" USING btree ("machineId");

--
-- Name: MasterOrder_bom_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MasterOrder_bom_idx" ON public."MasterOrder" USING btree (bom);

--
-- Name: MasterOrder_line_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MasterOrder_line_idx" ON public."MasterOrder" USING btree (line);

--
-- Name: MasterOrder_mo_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "MasterOrder_mo_key" ON public."MasterOrder" USING btree (mo);

--
-- Name: MasterOrder_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MasterOrder_status_idx" ON public."MasterOrder" USING btree (status);

--
-- Name: MaterialImport_line_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MaterialImport_line_at_idx" ON public."MaterialImport" USING btree (line, at);

--
-- Name: MaterialImport_sha256_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MaterialImport_sha256_idx" ON public."MaterialImport" USING btree (sha256);

--
-- Name: MaterialRevision_importId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MaterialRevision_importId_idx" ON public."MaterialRevision" USING btree ("importId");

--
-- Name: MaterialRevision_line_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MaterialRevision_line_at_idx" ON public."MaterialRevision" USING btree (line, at);

--
-- Name: MaterialRevision_usageId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MaterialRevision_usageId_idx" ON public."MaterialRevision" USING btree ("usageId");

--
-- Name: MaterialUsage_bom_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MaterialUsage_bom_idx" ON public."MaterialUsage" USING btree (bom);

--
-- Name: MaterialUsage_line_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MaterialUsage_line_idx" ON public."MaterialUsage" USING btree (line);

--
-- Name: MaterialUsage_mo_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MaterialUsage_mo_idx" ON public."MaterialUsage" USING btree (mo);

--
-- Name: MaterialUsage_month_bom_mo_partCode_material_thicknessMm_sheetS; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "MaterialUsage_month_bom_mo_partCode_material_thicknessMm_sheetS" ON public."MaterialUsage" USING btree (month, bom, mo, "partCode", material, "thicknessMm", "sheetSize", batch);

--
-- Name: MaterialUsage_month_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MaterialUsage_month_idx" ON public."MaterialUsage" USING btree (month);

--
-- Name: MoMaterialBomLine_bomId_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "MoMaterialBomLine_bomId_code_key" ON public."MoMaterialBomLine" USING btree ("bomId", code);

--
-- Name: MoMaterialBom_bom_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MoMaterialBom_bom_item_idx" ON public."MoMaterialBom" USING btree (bom, item);

--
-- Name: MoMaterialBom_mo_item_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "MoMaterialBom_mo_item_key" ON public."MoMaterialBom" USING btree (mo, item);

--
-- Name: MoMaterialEntryLine_entryId_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "MoMaterialEntryLine_entryId_code_key" ON public."MoMaterialEntryLine" USING btree ("entryId", code);

--
-- Name: MoMaterialEntry_batchId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MoMaterialEntry_batchId_idx" ON public."MoMaterialEntry" USING btree ("batchId");

--
-- Name: MoMaterialEntry_bom_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MoMaterialEntry_bom_item_idx" ON public."MoMaterialEntry" USING btree (bom, item);

--
-- Name: MoMaterialEntry_mo_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MoMaterialEntry_mo_item_idx" ON public."MoMaterialEntry" USING btree (mo, item);

--
-- Name: MoMaterialSpec_mo_item_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "MoMaterialSpec_mo_item_code_key" ON public."MoMaterialSpec" USING btree (mo, item, code);

--
-- Name: MoMaterialSpec_mo_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "MoMaterialSpec_mo_item_idx" ON public."MoMaterialSpec" USING btree (mo, item);

--
-- Name: NestRunPart_bom_mo_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "NestRunPart_bom_mo_item_idx" ON public."NestRunPart" USING btree (bom, mo, item);

--
-- Name: NestRunPart_runId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "NestRunPart_runId_idx" ON public."NestRunPart" USING btree ("runId");

--
-- Name: NestRun_dept_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "NestRun_dept_idx" ON public."NestRun" USING btree (dept);

--
-- Name: PhysicalStock_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "PhysicalStock_code_key" ON public."PhysicalStock" USING btree (code);

--
-- Name: PlanOrder_bom_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PlanOrder_bom_idx" ON public."PlanOrder" USING btree (bom);

--
-- Name: PlanOrder_planNo_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PlanOrder_planNo_idx" ON public."PlanOrder" USING btree ("planNo");

--
-- Name: PlanOrder_planNo_mo_item_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "PlanOrder_planNo_mo_item_key" ON public."PlanOrder" USING btree ("planNo", mo, item);

--
-- Name: PlanSchedule_bom_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PlanSchedule_bom_idx" ON public."PlanSchedule" USING btree (bom);

--
-- Name: PlanSchedule_ovenDate_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PlanSchedule_ovenDate_idx" ON public."PlanSchedule" USING btree ("ovenDate");

--
-- Name: PlanSchedule_planNo_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PlanSchedule_planNo_idx" ON public."PlanSchedule" USING btree ("planNo");

--
-- Name: PowderScrapRevision_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PowderScrapRevision_at_idx" ON public."PowderScrapRevision" USING btree (at);

--
-- Name: PowderScrapRevision_scrapId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PowderScrapRevision_scrapId_idx" ON public."PowderScrapRevision" USING btree ("scrapId");

--
-- Name: PowderScrap_deletedAt_day_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PowderScrap_deletedAt_day_idx" ON public."PowderScrap" USING btree ("deletedAt", day);

--
-- Name: PushSubscription_endpoint_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON public."PushSubscription" USING btree (endpoint);

--
-- Name: PushSubscription_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PushSubscription_userId_idx" ON public."PushSubscription" USING btree ("userId");

--
-- Name: QueueNote_bom_mo_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "QueueNote_bom_mo_item_idx" ON public."QueueNote" USING btree (bom, mo, item);

--
-- Name: QueueNote_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "QueueNote_status_idx" ON public."QueueNote" USING btree (status);

--
-- Name: ReturnEntry_toDept_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ReturnEntry_toDept_status_idx" ON public."ReturnEntry" USING btree ("toDept", status);

--
-- Name: RunOrderEntry_mo_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RunOrderEntry_mo_idx" ON public."RunOrderEntry" USING btree (mo);

--
-- Name: Session_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Session_userId_idx" ON public."Session" USING btree ("userId");

--
-- Name: SheetCutLog_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SheetCutLog_date_idx" ON public."SheetCutLog" USING btree (date);

--
-- Name: SheetCutLog_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SheetCutLog_item_idx" ON public."SheetCutLog" USING btree (item);

--
-- Name: SheetCutLog_machineId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SheetCutLog_machineId_idx" ON public."SheetCutLog" USING btree ("machineId");

--
-- Name: ShiftEntry_date_dept_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ShiftEntry_date_dept_idx" ON public."ShiftEntry" USING btree (date, dept);

--
-- Name: ShiftEntry_date_dept_workerId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "ShiftEntry_date_dept_workerId_key" ON public."ShiftEntry" USING btree (date, dept, "workerId");

--
-- Name: ShiftEntry_machineId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ShiftEntry_machineId_idx" ON public."ShiftEntry" USING btree ("machineId");

--
-- Name: ShiftEntry_workerId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ShiftEntry_workerId_idx" ON public."ShiftEntry" USING btree ("workerId");

--
-- Name: SimScenario_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "SimScenario_name_key" ON public."SimScenario" USING btree (name);

--
-- Name: StageCapacity_dept_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "StageCapacity_dept_key" ON public."StageCapacity" USING btree (dept);

--
-- Name: StdFgMap_fg_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "StdFgMap_fg_key" ON public."StdFgMap" USING btree (fg);

--
-- Name: StdTime_kva_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "StdTime_kva_key" ON public."StdTime" USING btree (kva);

--
-- Name: TaskAssignee_taskId_userId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "TaskAssignee_taskId_userId_key" ON public."TaskAssignee" USING btree ("taskId", "userId");

--
-- Name: TaskAssignee_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "TaskAssignee_userId_idx" ON public."TaskAssignee" USING btree ("userId");

--
-- Name: TaskRepeat_enabled_nextOn_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "TaskRepeat_enabled_nextOn_idx" ON public."TaskRepeat" USING btree (enabled, "nextOn");

--
-- Name: TaskRepeat_ownerId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "TaskRepeat_ownerId_idx" ON public."TaskRepeat" USING btree ("ownerId");

--
-- Name: TaskTemplate_ownerId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "TaskTemplate_ownerId_idx" ON public."TaskTemplate" USING btree ("ownerId");

--
-- Name: TaskUpdate_taskId_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "TaskUpdate_taskId_id_idx" ON public."TaskUpdate" USING btree ("taskId", id);

--
-- Name: Task_batchId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Task_batchId_idx" ON public."Task" USING btree ("batchId");

--
-- Name: Task_createdById_activityAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Task_createdById_activityAt_idx" ON public."Task" USING btree ("createdById", "activityAt");

--
-- Name: Task_status_dueDate_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Task_status_dueDate_idx" ON public."Task" USING btree (status, "dueDate");

--
-- Name: UserPref_userId_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "UserPref_userId_key_key" ON public."UserPref" USING btree ("userId", key);

--
-- Name: User_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "User_email_key" ON public."User" USING btree (email);

--
-- Name: Worker_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Worker_active_idx" ON public."Worker" USING btree (active);

--
-- Name: Worker_empId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Worker_empId_key" ON public."Worker" USING btree ("empId");

--
-- Name: Worker_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Worker_name_key" ON public."Worker" USING btree (name);

--
-- Name: WorklistDateOverride_bom_mo_item_origISO_newDate_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "WorklistDateOverride_bom_mo_item_origISO_newDate_key" ON public."WorklistDateOverride" USING btree (bom, mo, item, "origISO", "newDate");

--
-- Name: WorklistLineHide_dept_bom_mo_item_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "WorklistLineHide_dept_bom_mo_item_key" ON public."WorklistLineHide" USING btree (dept, bom, mo, item);

--
-- Name: WorklistMachine_dept_bom_mo_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "WorklistMachine_dept_bom_mo_item_idx" ON public."WorklistMachine" USING btree (dept, bom, mo, item);

--
-- Name: WorklistMachine_dept_bom_mo_item_machineId_sheet_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "WorklistMachine_dept_bom_mo_item_machineId_sheet_key" ON public."WorklistMachine" USING btree (dept, bom, mo, item, "machineId", sheet);

--
-- Name: WorklistMachine_machineId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "WorklistMachine_machineId_idx" ON public."WorklistMachine" USING btree ("machineId");

--
-- Name: WorklistPush_dept_mo_item_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "WorklistPush_dept_mo_item_key" ON public."WorklistPush" USING btree (dept, mo, item);

--
-- Name: CloseoutEntry CloseoutEntry_audit_del; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "CloseoutEntry_audit_del" AFTER DELETE ON public."CloseoutEntry" REFERENCING OLD TABLE AS audit_old FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('orderMo,closeoutMo,soi', '', '');

--
-- Name: CloseoutEntry CloseoutEntry_audit_ins; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "CloseoutEntry_audit_ins" AFTER INSERT ON public."CloseoutEntry" REFERENCING NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('orderMo,closeoutMo,soi', '', '');

--
-- Name: CloseoutEntry CloseoutEntry_audit_upd; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "CloseoutEntry_audit_upd" AFTER UPDATE ON public."CloseoutEntry" REFERENCING OLD TABLE AS audit_old NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('orderMo,closeoutMo,soi', '', '');

--
-- Name: CloseoutNote CloseoutNote_audit_del; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "CloseoutNote_audit_del" AFTER DELETE ON public."CloseoutNote" REFERENCING OLD TABLE AS audit_old FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('entryId', '', '');

--
-- Name: CloseoutNote CloseoutNote_audit_ins; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "CloseoutNote_audit_ins" AFTER INSERT ON public."CloseoutNote" REFERENCING NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('entryId', '', '');

--
-- Name: CloseoutNote CloseoutNote_audit_upd; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "CloseoutNote_audit_upd" AFTER UPDATE ON public."CloseoutNote" REFERENCING OLD TABLE AS audit_old NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('entryId', '', '');

--
-- Name: HandoverEntry HandoverEntry_audit_del; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "HandoverEntry_audit_del" AFTER DELETE ON public."HandoverEntry" REFERENCING OLD TABLE AS audit_old FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('mo,bom', '', '');

--
-- Name: HandoverEntry HandoverEntry_audit_ins; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "HandoverEntry_audit_ins" AFTER INSERT ON public."HandoverEntry" REFERENCING NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('mo,bom', '', '');

--
-- Name: HandoverEntry HandoverEntry_audit_upd; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "HandoverEntry_audit_upd" AFTER UPDATE ON public."HandoverEntry" REFERENCING OLD TABLE AS audit_old NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('mo,bom', '', '');

--
-- Name: MasterOrder MasterOrder_audit_del; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "MasterOrder_audit_del" AFTER DELETE ON public."MasterOrder" REFERENCING OLD TABLE AS audit_old FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('mo', '', '');

--
-- Name: MasterOrder MasterOrder_audit_ins; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "MasterOrder_audit_ins" AFTER INSERT ON public."MasterOrder" REFERENCING NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('mo', '', '');

--
-- Name: MasterOrder MasterOrder_audit_upd; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "MasterOrder_audit_upd" AFTER UPDATE ON public."MasterOrder" REFERENCING OLD TABLE AS audit_old NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('mo', '', '');

--
-- Name: ReturnEntry ReturnEntry_audit_del; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "ReturnEntry_audit_del" AFTER DELETE ON public."ReturnEntry" REFERENCING OLD TABLE AS audit_old FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('mo,bom', '', '');

--
-- Name: ReturnEntry ReturnEntry_audit_ins; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "ReturnEntry_audit_ins" AFTER INSERT ON public."ReturnEntry" REFERENCING NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('mo,bom', '', '');

--
-- Name: ReturnEntry ReturnEntry_audit_upd; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "ReturnEntry_audit_upd" AFTER UPDATE ON public."ReturnEntry" REFERENCING OLD TABLE AS audit_old NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('mo,bom', '', '');

--
-- Name: Settings Settings_audit_del; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "Settings_audit_del" AFTER DELETE ON public."Settings" REFERENCING OLD TABLE AS audit_old FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('', '', '');

--
-- Name: Settings Settings_audit_ins; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "Settings_audit_ins" AFTER INSERT ON public."Settings" REFERENCING NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('', '', '');

--
-- Name: Settings Settings_audit_upd; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "Settings_audit_upd" AFTER UPDATE ON public."Settings" REFERENCING OLD TABLE AS audit_old NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('', '', '');

--
-- Name: User User_audit_del; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "User_audit_del" AFTER DELETE ON public."User" REFERENCING OLD TABLE AS audit_old FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('email', 'passwordHash', '');

--
-- Name: User User_audit_ins; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "User_audit_ins" AFTER INSERT ON public."User" REFERENCING NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('email', 'passwordHash', '');

--
-- Name: User User_audit_upd; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER "User_audit_upd" AFTER UPDATE ON public."User" REFERENCING OLD TABLE AS audit_old NEW TABLE AS audit_new FOR EACH STATEMENT EXECUTE FUNCTION public.audit_rows('email', 'passwordHash', '');

--
-- Name: AiAccess AiAccess_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiAccess"
    ADD CONSTRAINT "AiAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiAction AiAction_automationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiAction"
    ADD CONSTRAINT "AiAction_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES public."Automation"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: AiAction AiAction_conversationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiAction"
    ADD CONSTRAINT "AiAction_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES public."AiConversation"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: AiAction AiAction_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiAction"
    ADD CONSTRAINT "AiAction_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiConversation AiConversation_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiConversation"
    ADD CONSTRAINT "AiConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiFeedback AiFeedback_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiFeedback"
    ADD CONSTRAINT "AiFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: AiFile AiFile_conversationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiFile"
    ADD CONSTRAINT "AiFile_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES public."AiConversation"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiFile AiFile_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiFile"
    ADD CONSTRAINT "AiFile_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiInboxItem AiInboxItem_automationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiInboxItem"
    ADD CONSTRAINT "AiInboxItem_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES public."Automation"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: AiInboxItem AiInboxItem_fromUserId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiInboxItem"
    ADD CONSTRAINT "AiInboxItem_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: AiInboxItem AiInboxItem_reminderId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiInboxItem"
    ADD CONSTRAINT "AiInboxItem_reminderId_fkey" FOREIGN KEY ("reminderId") REFERENCES public."FloorReminder"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiInboxItem AiInboxItem_taskId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiInboxItem"
    ADD CONSTRAINT "AiInboxItem_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES public."Task"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiInboxItem AiInboxItem_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiInboxItem"
    ADD CONSTRAINT "AiInboxItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiJob AiJob_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiJob"
    ADD CONSTRAINT "AiJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiMemory AiMemory_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiMemory"
    ADD CONSTRAINT "AiMemory_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiMessage AiMessage_conversationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiMessage"
    ADD CONSTRAINT "AiMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES public."AiConversation"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiPlaybookRevision AiPlaybookRevision_entryId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiPlaybookRevision"
    ADD CONSTRAINT "AiPlaybookRevision_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES public."AiPlaybookEntry"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiReportFormVersion AiReportFormVersion_reportId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReportFormVersion"
    ADD CONSTRAINT "AiReportFormVersion_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES public."AiReport"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiReportForm AiReportForm_reportId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReportForm"
    ADD CONSTRAINT "AiReportForm_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES public."AiReport"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiReportVersion AiReportVersion_reportId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReportVersion"
    ADD CONSTRAINT "AiReportVersion_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES public."AiReport"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiReport AiReport_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiReport"
    ADD CONSTRAINT "AiReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiStoreRow AiStoreRow_storeId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiStoreRow"
    ADD CONSTRAINT "AiStoreRow_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES public."AiStore"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: AiUsage AiUsage_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiUsage"
    ADD CONSTRAINT "AiUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: AutomationRun AutomationRun_automationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AutomationRun"
    ADD CONSTRAINT "AutomationRun_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES public."Automation"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: Automation Automation_ownerId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Automation"
    ADD CONSTRAINT "Automation_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ChatGroupMember ChatGroupMember_groupId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatGroupMember"
    ADD CONSTRAINT "ChatGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES public."ChatGroup"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ChatGroupMember ChatGroupMember_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatGroupMember"
    ADD CONSTRAINT "ChatGroupMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ChatMessageHide ChatMessageHide_messageId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatMessageHide"
    ADD CONSTRAINT "ChatMessageHide_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES public."ChatMessage"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ChatMessage ChatMessage_fromId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatMessage"
    ADD CONSTRAINT "ChatMessage_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ChatMessage ChatMessage_groupId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatMessage"
    ADD CONSTRAINT "ChatMessage_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES public."ChatGroup"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ChatMessage ChatMessage_replyToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatMessage"
    ADD CONSTRAINT "ChatMessage_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES public."ChatMessage"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: ChatMessage ChatMessage_toId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatMessage"
    ADD CONSTRAINT "ChatMessage_toId_fkey" FOREIGN KEY ("toId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ChatReaction ChatReaction_messageId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChatReaction"
    ADD CONSTRAINT "ChatReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES public."ChatMessage"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: CloseoutNote CloseoutNote_entryId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CloseoutNote"
    ADD CONSTRAINT "CloseoutNote_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES public."CloseoutEntry"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ConsumableIssueRecipient ConsumableIssueRecipient_issueId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssueRecipient"
    ADD CONSTRAINT "ConsumableIssueRecipient_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES public."ConsumableIssue"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ConsumableIssueRecipient ConsumableIssueRecipient_workerId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssueRecipient"
    ADD CONSTRAINT "ConsumableIssueRecipient_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES public."Worker"(id) ON UPDATE CASCADE ON DELETE RESTRICT;

--
-- Name: ConsumableIssueRevision ConsumableIssueRevision_issueId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssueRevision"
    ADD CONSTRAINT "ConsumableIssueRevision_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES public."ConsumableIssue"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ConsumableIssue ConsumableIssue_itemId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssue"
    ADD CONSTRAINT "ConsumableIssue_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES public."ConsumableItem"(id) ON UPDATE CASCADE ON DELETE RESTRICT;

--
-- Name: ConsumableIssue ConsumableIssue_recordedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssue"
    ADD CONSTRAINT "ConsumableIssue_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: ConsumableIssue ConsumableIssue_workerId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableIssue"
    ADD CONSTRAINT "ConsumableIssue_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES public."Worker"(id) ON UPDATE CASCADE ON DELETE RESTRICT;

--
-- Name: ConsumableLimit ConsumableLimit_itemId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConsumableLimit"
    ADD CONSTRAINT "ConsumableLimit_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES public."ConsumableItem"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: FloorReminder FloorReminder_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FloorReminder"
    ADD CONSTRAINT "FloorReminder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: HandoverEntry HandoverEntry_machineId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."HandoverEntry"
    ADD CONSTRAINT "HandoverEntry_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES public."Machine"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: MachineDowntime MachineDowntime_machineId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MachineDowntime"
    ADD CONSTRAINT "MachineDowntime_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES public."Machine"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: MachineItemTime MachineItemTime_machineId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MachineItemTime"
    ADD CONSTRAINT "MachineItemTime_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES public."Machine"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: MachineRule MachineRule_machineId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MachineRule"
    ADD CONSTRAINT "MachineRule_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES public."Machine"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ManualJobPart ManualJobPart_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ManualJobPart"
    ADD CONSTRAINT "ManualJobPart_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."ManualJob"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: ManualJob ManualJob_machineId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ManualJob"
    ADD CONSTRAINT "ManualJob_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES public."Machine"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: MaterialRevision MaterialRevision_importId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MaterialRevision"
    ADD CONSTRAINT "MaterialRevision_importId_fkey" FOREIGN KEY ("importId") REFERENCES public."MaterialImport"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: MoMaterialBomLine MoMaterialBomLine_bomId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialBomLine"
    ADD CONSTRAINT "MoMaterialBomLine_bomId_fkey" FOREIGN KEY ("bomId") REFERENCES public."MoMaterialBom"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: MoMaterialEntryLine MoMaterialEntryLine_entryId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MoMaterialEntryLine"
    ADD CONSTRAINT "MoMaterialEntryLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES public."MoMaterialEntry"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: NestRunPart NestRunPart_runId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."NestRunPart"
    ADD CONSTRAINT "NestRunPart_runId_fkey" FOREIGN KEY ("runId") REFERENCES public."NestRun"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: PlanOrder PlanOrder_planNo_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PlanOrder"
    ADD CONSTRAINT "PlanOrder_planNo_fkey" FOREIGN KEY ("planNo") REFERENCES public."Plan"("planNo") ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: PlanSchedule PlanSchedule_planNo_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PlanSchedule"
    ADD CONSTRAINT "PlanSchedule_planNo_fkey" FOREIGN KEY ("planNo") REFERENCES public."Plan"("planNo") ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: PowderScrapRevision PowderScrapRevision_scrapId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PowderScrapRevision"
    ADD CONSTRAINT "PowderScrapRevision_scrapId_fkey" FOREIGN KEY ("scrapId") REFERENCES public."PowderScrap"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: PowderScrap PowderScrap_recordedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PowderScrap"
    ADD CONSTRAINT "PowderScrap_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: PushSubscription PushSubscription_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PushSubscription"
    ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: Session Session_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Session"
    ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: SheetCutLog SheetCutLog_machineId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SheetCutLog"
    ADD CONSTRAINT "SheetCutLog_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES public."Machine"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: ShiftEntry ShiftEntry_machineId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ShiftEntry"
    ADD CONSTRAINT "ShiftEntry_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES public."Machine"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: ShiftEntry ShiftEntry_workerId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ShiftEntry"
    ADD CONSTRAINT "ShiftEntry_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES public."Worker"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: TaskAssignee TaskAssignee_taskId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskAssignee"
    ADD CONSTRAINT "TaskAssignee_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES public."Task"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: TaskAssignee TaskAssignee_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskAssignee"
    ADD CONSTRAINT "TaskAssignee_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: TaskRepeat TaskRepeat_ownerId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskRepeat"
    ADD CONSTRAINT "TaskRepeat_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: TaskTemplate TaskTemplate_ownerId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskTemplate"
    ADD CONSTRAINT "TaskTemplate_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: TaskUpdate TaskUpdate_authorId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskUpdate"
    ADD CONSTRAINT "TaskUpdate_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: TaskUpdate TaskUpdate_taskId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaskUpdate"
    ADD CONSTRAINT "TaskUpdate_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES public."Task"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: Task Task_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Task"
    ADD CONSTRAINT "Task_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: Task Task_repeatId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Task"
    ADD CONSTRAINT "Task_repeatId_fkey" FOREIGN KEY ("repeatId") REFERENCES public."TaskRepeat"(id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: UserPref UserPref_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserPref"
    ADD CONSTRAINT "UserPref_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: WorklistMachine WorklistMachine_machineId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WorklistMachine"
    ADD CONSTRAINT "WorklistMachine_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES public."Machine"(id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO ai_reader;

--
-- Name: TABLE "AiStore"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."AiStore" TO ai_reader;

--
-- Name: TABLE "AiStoreRow"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."AiStoreRow" TO ai_reader;

--
-- Name: TABLE "CenterStdTime"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."CenterStdTime" TO ai_reader;

--
-- Name: TABLE "CloseoutEntry"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."CloseoutEntry" TO ai_reader;

--
-- Name: TABLE "CloseoutNote"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."CloseoutNote" TO ai_reader;

--
-- Name: TABLE "ConsumableCatalogueChange"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ConsumableCatalogueChange" TO ai_reader;

--
-- Name: TABLE "ConsumableHeadcount"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ConsumableHeadcount" TO ai_reader;

--
-- Name: TABLE "ConsumableIssue"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ConsumableIssue" TO ai_reader;

--
-- Name: TABLE "ConsumableIssueRecipient"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ConsumableIssueRecipient" TO ai_reader;

--
-- Name: TABLE "ConsumableIssueRevision"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ConsumableIssueRevision" TO ai_reader;

--
-- Name: TABLE "ConsumableItem"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ConsumableItem" TO ai_reader;

--
-- Name: TABLE "ConsumableLimit"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ConsumableLimit" TO ai_reader;

--
-- Name: TABLE "DeptDayHours"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."DeptDayHours" TO ai_reader;

--
-- Name: TABLE "FloorLayout"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."FloorLayout" TO ai_reader;

--
-- Name: TABLE "FloorReminder"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."FloorReminder" TO ai_reader;

--
-- Name: TABLE "HandoverEntry"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."HandoverEntry" TO ai_reader;

--
-- Name: TABLE "Holiday"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."Holiday" TO ai_reader;

--
-- Name: TABLE "KpiSnapshot"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."KpiSnapshot" TO ai_reader;

--
-- Name: TABLE "LvStdTime"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."LvStdTime" TO ai_reader;

--
-- Name: TABLE "Machine"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."Machine" TO ai_reader;

--
-- Name: TABLE "MachineDowntime"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."MachineDowntime" TO ai_reader;

--
-- Name: TABLE "MachineItemTime"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."MachineItemTime" TO ai_reader;

--
-- Name: TABLE "MachineRule"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."MachineRule" TO ai_reader;

--
-- Name: TABLE "ManualJob"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ManualJob" TO ai_reader;

--
-- Name: TABLE "ManualJobPart"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ManualJobPart" TO ai_reader;

--
-- Name: TABLE "MasterOrder"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."MasterOrder" TO ai_reader;

--
-- Name: TABLE "MaterialUsage"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."MaterialUsage" TO ai_reader;

--
-- Name: TABLE "MoMaterialBom"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."MoMaterialBom" TO ai_reader;

--
-- Name: TABLE "MoMaterialBomLine"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."MoMaterialBomLine" TO ai_reader;

--
-- Name: TABLE "MoMaterialEntry"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."MoMaterialEntry" TO ai_reader;

--
-- Name: TABLE "MoMaterialEntryLine"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."MoMaterialEntryLine" TO ai_reader;

--
-- Name: TABLE "MoMaterialSpec"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."MoMaterialSpec" TO ai_reader;

--
-- Name: TABLE "NestRun"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."NestRun" TO ai_reader;

--
-- Name: TABLE "NestRunPart"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."NestRunPart" TO ai_reader;

--
-- Name: TABLE "PhysicalStock"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."PhysicalStock" TO ai_reader;

--
-- Name: TABLE "Plan"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."Plan" TO ai_reader;

--
-- Name: TABLE "PlanOrder"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."PlanOrder" TO ai_reader;

--
-- Name: TABLE "PlanSchedule"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."PlanSchedule" TO ai_reader;

--
-- Name: TABLE "PowderScrap"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."PowderScrap" TO ai_reader;

--
-- Name: TABLE "PowderScrapRevision"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."PowderScrapRevision" TO ai_reader;

--
-- Name: TABLE "QueueNote"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."QueueNote" TO ai_reader;

--
-- Name: TABLE "ReturnEntry"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ReturnEntry" TO ai_reader;

--
-- Name: TABLE "RunOrderEntry"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."RunOrderEntry" TO ai_reader;

--
-- Name: TABLE "Settings"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."Settings" TO ai_reader;

--
-- Name: TABLE "SheetCutLog"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."SheetCutLog" TO ai_reader;

--
-- Name: TABLE "ShiftEntry"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."ShiftEntry" TO ai_reader;

--
-- Name: TABLE "SimScenario"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."SimScenario" TO ai_reader;

--
-- Name: TABLE "StageCapacity"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."StageCapacity" TO ai_reader;

--
-- Name: TABLE "StdFgMap"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."StdFgMap" TO ai_reader;

--
-- Name: TABLE "StdTime"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."StdTime" TO ai_reader;

--
-- Name: COLUMN "User".id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public."User" TO ai_reader;

--
-- Name: COLUMN "User".name; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(name) ON TABLE public."User" TO ai_reader;

--
-- Name: COLUMN "User".active; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(active) ON TABLE public."User" TO ai_reader;

--
-- Name: TABLE "Worker"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."Worker" TO ai_reader;

--
-- Name: TABLE "WorklistDateOverride"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."WorklistDateOverride" TO ai_reader;

--
-- Name: TABLE "WorklistLineHide"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."WorklistLineHide" TO ai_reader;

--
-- Name: TABLE "WorklistMachine"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."WorklistMachine" TO ai_reader;

--
-- Name: TABLE "WorklistPush"; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public."WorklistPush" TO ai_reader;

--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ai_reader;

--
--

-- The settings row. It carries the password of ai_reader: 64 hex characters
-- from the database's own strong random source, made here and written
-- nowhere else.
INSERT INTO public."AiSettings" ("id", "dbPassword", "updatedAt")
VALUES (1, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), CURRENT_TIMESTAMP);

DO $$
DECLARE pw text;
BEGIN
  SELECT "dbPassword" INTO pw FROM public."AiSettings" WHERE "id" = 1;
  EXECUTE format('ALTER ROLE ai_reader WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 20 PASSWORD %L', pw);
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO ai_reader', current_database());
END $$;

-- It only ever reads, and never for long.
ALTER ROLE ai_reader SET default_transaction_read_only = on;
ALTER ROLE ai_reader SET statement_timeout = '15s';
ALTER ROLE ai_reader SET idle_in_transaction_session_timeout = '30s';
