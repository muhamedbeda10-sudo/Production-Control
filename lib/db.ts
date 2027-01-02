import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaClient } from "@prisma/client";

// The app's one database client — and the audit log's "who".
//
// The database writes the audit log itself (the audit_rows trigger, the
// audit_log migration): what a row was before and after, and when. Only the
// app knows WHO, so every write to an audited table carries the name with it,
// as a setting of the statement's own transaction (app.actor) the trigger
// reads:
//   - a write on its own becomes a two-statement transaction: the name, then
//     the write;
//   - a transaction (`$transaction`, either form) has the name set first.
// With nobody to name (a script outside the app) nothing is added and the
// write goes as it always did. A write made through this client from INSIDE
// a transaction's body, rather than through its `tx`, is on another
// connection: it is logged, but with no name — write through `tx`. Naming never fails a write: an actor that
// cannot be worked out is left out.

/** Who a write is made by, as the audit log records it. */
export interface AuditActor {
  id: number | null;
  name: string;
  /** "ai" | "automation" when the assistant made it for the person. */
  via?: string | null;
}

/** The trigger tables: every table a migration gives the audit_rows trigger (`audit_table(...)`) and that still exists.
 *  The one list of them: tests/auditCoverage.test.ts fails when it and the migrations differ (docs/audit-log.md). */
export const AUDITED_TABLES = [
  "AiAction", "AppState", "AssistantKept", "AssistantSetup", "CardList", "CloseoutEntry", "CloseoutNote", "CutProgram", "DeptAsk", "FastActionCell",
  "LibBomRoute", "LibComponent", "LibGap", "LibMtrItem", "LibRouting", "Machine", "MachineDayPlan", "MachineDowntime", "MachineQueue",
  "PaperForm", "PaperFormCode", "PlantDept", "PlantDeptPaper", "PushDevice", "QualityAccepted", "ReportDef", "Request", "Settings", "Target",
  "User", "ViewSetting",
] as const;
const AUDITED: ReadonlySet<string> = new Set(AUDITED_TABLES);
const WRITES: ReadonlySet<string> = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert", "delete", "deleteMany"]);

type Resolver = () => Promise<AuditActor | null>;
let resolver: Promise<Resolver> | null = null;

/** How the client finds who is asking: the app's own way (the signed-in
 *  person, or the one the assistant acts for — lib/server/auditActor.ts),
 *  loaded on the first write so this file stays free of the app's server
 *  code; where that cannot load (a script outside the app), nobody. */
function resolveActor(): Promise<AuditActor | null> {
  resolver ??= import("@/lib/server/auditActor").then((m): Resolver => m.currentAuditActor, (): Resolver => async () => null);
  return resolver.then((find) => find());
}

/** Name the writes of a script or a test (the app needs no call). */
export function setAuditActorResolver(fn: Resolver): void {
  resolver = Promise.resolve(fn);
}

/** Who makes a write now, as the audit log names them: null when there is nobody to name (never throws). */
export async function auditActorNow(): Promise<AuditActor | null> {
  try {
    return await resolveActor();
  } catch {
    return null;
  }
}

const reasons = new AsyncLocalStorage<string>();

/** Run writes with the reason the audit log keeps beside them (AuditLog.reason): the trigger reads it off the
 *  transaction's actor, audited() off this. Wrap the whole `$transaction` call: the name is set as it begins. */
export function withAuditReason<T>(reason: string, fn: () => Promise<T>): Promise<T> {
  // awaited inside: a query of the client begins only when it is awaited, and one begun outside would lose its reason
  return reasons.run(reason, async () => await fn());
}

/** The reason the writes made now run under (withAuditReason), null when none. */
export const auditReasonNow = (): string | null => reasons.getStore()?.trim() || null;

/** The actor as the trigger reads it, "" when there is nobody to name and no reason. */
async function actorSetting(): Promise<string> {
  const a = await auditActorNow();
  const reason = auditReasonNow();
  if (!a && !reason) return "";
  return JSON.stringify({ id: a?.id ?? null, name: a?.name ?? null, via: a?.via ?? null, ...(reason ? { reason } : {}) });
}

/** Inside a transaction that already carries the name. */
const inTx = new AsyncLocalStorage<true>();

type Raw = Pick<PrismaClient, "$executeRaw">;
const stamp = (db: Raw, actor: string) => db.$executeRaw`SELECT set_config('app.actor', ${actor}, true)`;

/** The pool the app keeps (audit DATA-10): Prisma's own default is 2 × CPUs + 1, 5 on the 2-vCPU server, where a few
 *  saves waiting on a lock could take every connection from the pages. */
const POOL = 10;

/** `url` with an explicit `connection_limit` (DB_POOL_SIZE, else POOL) unless it already names one; undefined (Prisma
 *  reads DATABASE_URL as before) when there is no URL or it cannot be read. */
export function pooledUrl(url: string | undefined, size = Number(process.env.DB_POOL_SIZE) || POOL): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.searchParams.has("connection_limit")) return url;
    u.searchParams.set("connection_limit", String(size));
    return u.toString();
  } catch {
    return undefined;
  }
}

function build(): PrismaClient {
  const base = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    datasourceUrl: pooledUrl(process.env.DATABASE_URL),
  });
  const audited = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!AUDITED.has(model) || !WRITES.has(operation) || inTx.getStore()) return query(args);
          const actor = await actorSetting();
          if (!actor) return query(args);
          const [, result] = await base.$transaction([stamp(base, actor), query(args)]);
          return result;
        },
      },
    },
  });
  // the extension only wraps queries: the client reads and types as before
  const client = audited as unknown as PrismaClient;
  const transaction = async (arg: unknown, options?: unknown): Promise<unknown> => {
    const actor = await actorSetting();
    const run = client.$transaction.bind(client) as (a: unknown, o?: unknown) => Promise<unknown>;
    if (typeof arg === "function") {
      const body = arg as (tx: Raw) => Promise<unknown>;
      return run((tx: Raw) => inTx.run(true, async () => {
        if (actor) await stamp(tx, actor);
        return body(tx);
      }), options);
    }
    return inTx.run(true, async () => {
      if (!actor || !Array.isArray(arg)) return run(arg, options);
      const [, ...results] = (await run([stamp(client, actor), ...arg], options)) as unknown[];
      return results;
    });
  };
  return new Proxy(client, {
    get(target, prop, receiver) {
      return prop === "$transaction" ? transaction : Reflect.get(target, prop, receiver);
    },
  });
}

// One PrismaClient (one pool) per process: across hot-reloads in dev, and across the bundles Next builds in
// production (pages, API routes, the start-up hook), each with its own copy of this file (audit DATA-10).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = (globalForPrisma.prisma ??= build());
