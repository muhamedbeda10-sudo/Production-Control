import { describe, it, expect, vi, beforeEach } from "vitest";

// lib/db.ts names who makes each write to an audited table, for the audit log
// the database keeps: every write of the app passes through it. A stand-in
// for Prisma's client records what the real one would be asked to run — the
// behaviour against a real PostgreSQL was checked by hand when this was written.

const h = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("@prisma/client", () => {
  type Hook = (p: { model: string; operation: string; args: unknown; query: (a: unknown) => Promise<unknown> }) => Promise<unknown>;
  const isStamp = (x: unknown): x is { stamp: string } => !!x && typeof x === "object" && "stamp" in x;
  class PrismaClient {
    // the name's statement: SELECT set_config('app.actor', <value>, true)
    $executeRaw(_sql: TemplateStringsArray, ...values: unknown[]) {
      return { stamp: String(values[0]) };
    }
    // the base client's batch: the single-write path
    async $transaction(ops: unknown[]) {
      h.calls.push(`base.batch:${ops.length}`);
      const out: unknown[] = [];
      for (const op of ops) out.push(isStamp(op) ? (h.calls.push(`base.stamp:${op.stamp}`), 1) : await op);
      return out;
    }
    $extends(ext: { query: { $allModels: { $allOperations: Hook } } }) {
      const hook = ext.query.$allModels.$allOperations;
      // like Prisma's own, an operation runs when it is awaited, not when it is made
      const model = (name: string) => new Proxy({}, {
        get: (_t, operation: string) => (args: unknown) => ({
          then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) =>
            hook({ model: name, operation, args, query: async (a) => { h.calls.push(`${name}.${operation}`); return { model: name, operation, args: a }; } }).then(ok, no),
        }),
      });
      const client = Object.create(this) as Record<string, unknown>;
      client.masterOrder = model("MasterOrder");
      client.session = model("Session");
      client.$transaction = async (arg: unknown) => {
        if (typeof arg === "function") {
          h.calls.push("itx.begin");
          const tx = {
            $executeRaw: async (_sql: TemplateStringsArray, ...values: unknown[]) => { h.calls.push(`itx.stamp:${String(values[0])}`); return 1; },
            masterOrder: model("MasterOrder"),
          };
          return (arg as (t: unknown) => Promise<unknown>)(tx);
        }
        const ops = arg as unknown[];
        h.calls.push(`batch:${ops.length}`);
        const out: unknown[] = [];
        for (const op of ops) out.push(isStamp(op) ? (h.calls.push(`batch.stamp:${op.stamp}`), 1) : await op);
        return out;
      };
      return client;
    }
  }
  return { PrismaClient };
});

const MONA = { id: 7, name: "Mona", via: null };
const STAMP = JSON.stringify(MONA);

type Db = typeof import("@/lib/db");
type Loose = Record<string, Record<string, (a?: unknown) => Promise<{ model: string; operation: string }>>>;

async function load(actor: (() => Promise<typeof MONA | null>) | null): Promise<{ db: Db; prisma: Loose }> {
  vi.resetModules();
  delete (globalThis as { prisma?: unknown }).prisma;
  const db = await import("@/lib/db");
  if (actor) db.setAuditActorResolver(actor);
  return { db, prisma: db.prisma as unknown as Loose };
}

beforeEach(() => { h.calls.length = 0; });

describe("a write on its own", () => {
  it("to an audited table goes in one transaction with the name before it, and hands back the write's own result", async () => {
    const { prisma } = await load(async () => MONA);
    const res = await prisma.masterOrder.update({ where: { mo: "MO-1" } });
    expect(res).toMatchObject({ model: "MasterOrder", operation: "update", args: { where: { mo: "MO-1" } } });
    // one two-statement transaction: the name, and the write
    expect([...h.calls].sort()).toEqual(["MasterOrder.update", "base.batch:2", `base.stamp:${STAMP}`]);
  });

  it("goes as it always did when there is nobody to name", async () => {
    const { prisma } = await load(async () => null);
    await prisma.masterOrder.update({});
    expect(h.calls).toEqual(["MasterOrder.update"]);
  });

  it("is never held back by a name that cannot be worked out", async () => {
    const { prisma } = await load(async () => { throw new Error("no session"); });
    await prisma.masterOrder.deleteMany({});
    expect(h.calls).toEqual(["MasterOrder.deleteMany"]);
  });

  it("is left alone on a table that is not audited, and on a read", async () => {
    const { prisma } = await load(async () => MONA);
    await prisma.session.update({});
    await prisma.masterOrder.findMany({});
    expect(h.calls).toEqual(["Session.update", "MasterOrder.findMany"]);
  });
});

describe("a transaction", () => {
  it("given as a function has the name set first, and its writes are not wrapped again", async () => {
    const { db } = await load(async () => MONA);
    const out = await db.prisma.$transaction(async (tx) => {
      await (tx as unknown as Loose).masterOrder.update({});
      return "done";
    });
    expect(out).toBe("done");
    expect(h.calls).toEqual(["itx.begin", `itx.stamp:${STAMP}`, "MasterOrder.update"]);
  });

  it("given as a list has the name put first, and hands back the list's own results in place", async () => {
    const { db, prisma } = await load(async () => MONA);
    const out = await db.prisma.$transaction([prisma.masterOrder.update({ a: 1 }), prisma.masterOrder.findMany({ b: 2 })] as never);
    expect(out).toEqual([
      expect.objectContaining({ operation: "update", args: { a: 1 } }),
      expect.objectContaining({ operation: "findMany", args: { b: 2 } }),
    ]);
    expect(h.calls).toEqual(["batch:3", `batch.stamp:${STAMP}`, "MasterOrder.update", "MasterOrder.findMany"]);
  });

  it("runs unchanged with nobody to name", async () => {
    const { db, prisma } = await load(async () => null);
    await db.prisma.$transaction(async (tx) => { await (tx as unknown as Loose).masterOrder.update({}); });
    await db.prisma.$transaction([prisma.masterOrder.update({})] as never);
    expect(h.calls).toEqual(["itx.begin", "MasterOrder.update", "batch:1", "MasterOrder.update"]);
  });
});
