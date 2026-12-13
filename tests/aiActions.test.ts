import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's approval cards (lib/server/ai/actions.ts): a proposal saves
// a card and changes nothing; the person's tap decides it once — Reject closes
// it, Approve rechecks the data and runs the change as them; a card past its
// day, a paused assistant or a screen taken away runs nothing.

const h = vi.hoisted(() => ({ rows: new Map<number, Record<string, unknown>>(), nextId: 1, paused: false, visible: true, hidden: new Set<string>(), keys: new Set<string>(), viaAi: 0, inAi: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/auditActor", () => ({ runViaAi: async <T>(fn: () => Promise<T>) => { h.viaAi++; h.inAi = true; try { return await fn(); } finally { h.inAi = false; } } }));
vi.mock("@/lib/server/auth", () => ({ hiddenTabsOf: () => h.hidden, hasPerm: (_u: unknown, k: string) => h.keys.has(k), getCurrentUser: async () => null }));
vi.mock("@/lib/server/ai/access", () => ({ assistantFor: async () => ({ on: h.visible, settings: { enabled: true, actionsPaused: h.paused } }) }));
vi.mock("@/lib/db", () => {
  // equality, {in}, {not: null} and a moment's {lt}/{lte} — what the module asks
  const one = (x: unknown, v: unknown): boolean => {
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const o = v as { in?: unknown[]; not?: unknown; lt?: Date; lte?: Date };
      if (o.in) return o.in.includes(x);
      if ("not" in o) return x !== o.not;
      if (!(x instanceof Date)) return false;
      return o.lt ? x < o.lt : o.lte ? x <= o.lte : false;
    }
    return x === v;
  };
  const match = (r: Record<string, unknown>, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([k, v]) => (k === "OR" ? (v as Record<string, unknown>[]).some((w) => match(r, w)) : one(r[k], v)));
  return {
    prisma: {
      aiAccess: { findUnique: async () => (h.visible ? { enabled: true } : null) },
      aiAction: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: h.nextId++, status: "proposed", result: null, error: null, toolUseId: null, reportedAt: null, decidedAt: null, ...data };
          h.rows.set(row.id as number, row);
          return row;
        },
        findFirst: async ({ where }: { where: Record<string, unknown> }) => [...h.rows.values()].find((r) => match(r, where)) ?? null,
        findMany: async ({ where }: { where: Record<string, unknown> }) => [...h.rows.values()].filter((r) => match(r, where)),
        updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          const hit = [...h.rows.values()].filter((r) => match(r, where));
          for (const r of hit) Object.assign(r, data);
          return { count: hit.length };
        },
        update: async ({ where, data }: { where: { id: number }; data: Record<string, unknown> }) => Object.assign(h.rows.get(where.id)!, data),
      },
    },
  };
});

import { chatActions, decideAiAction, proposeTool, unreportedActions } from "@/lib/server/ai/actions";
import type { ActionDef, AnyActionDef, ToolCtx } from "@/lib/server/ai/tools/types";
import type { User } from "@prisma/client";

const sara = { id: 7, name: "Sara" } as User;
const ctx: ToolCtx = { user: sara, hidden: new Set(), now: new Date("2026-12-04T08:00:00Z"), todayISO: "2026-12-04", conversationId: 3, toolUseId: "toolu_1" };
let data = "v1";
const ran: string[] = [];
const def: ActionDef<{ n: number }> = {
  name: "propose_thing", title: "Do the thing", description: "PROPOSE a thing: an approval card.", tabs: ["planning"],
  schema: { type: "object", additionalProperties: false, required: ["n"], properties: { n: { type: "integer", minimum: 1 } } },
  prepare: async (input) => (input.n > 5 ? "Too many." : { title: `Do it ${input.n} times`, summary: "It does it.", changes: [{ label: "Times", after: String(input.n) }], risk: "low", snapshot: { data } }),
  recheck: async (_i, snap) => (snap.data === data ? null : "The data changed."),
  execute: async (input, by) => {
    if (input.n === 4) throw new Error("The planner refused it.");
    ran.push(`${by.name}:${input.n}${h.inAi ? " via ai" : ""}`);
    return `Did it ${input.n} times.`;
  },
};
const tool = proposeTool(def);
const defs = new Map<string, AnyActionDef>([[def.name, def]]);

beforeEach(() => {
  h.rows.clear();
  h.nextId = 1;
  h.paused = false;
  h.visible = true;
  h.hidden.clear();
  h.keys.clear();
  h.viaAi = 0;
  data = "v1";
  ran.length = 0;
});

describe("a proposal", () => {
  it("saves a card under the model's call, valid to the end of the factory day, and does nothing else", async () => {
    const r = await tool.run({ n: 2 }, ctx);
    expect(r.ok).toBe(true);
    expect(r.text).toContain("NOTHING has been done");
    expect(r.action).toMatchObject({ id: 1, toolUseId: "toolu_1", title: "Do it 2 times", status: "proposed", expiresAtISO: "2026-12-04T22:00:00.000Z" });
    expect(h.rows.get(1)).toMatchObject({ userId: 7, conversationId: 3, tool: "propose_thing", input: { n: 2 }, snapshot: { data: "v1" } });
    expect(ran).toEqual([]);
    expect(tool).toMatchObject({ kind: "propose", serial: true, tabs: ["planning"] });
  });
  it("says why when the change cannot be proposed, and saves no card", async () => {
    const r = await tool.run({ n: 9 }, ctx);
    expect(r).toEqual({ ok: false, text: "Too many." });
    expect(h.rows.size).toBe(0);
  });
});

describe("the person's tap", () => {
  const propose = async (n: number) => (await tool.run({ n }, ctx)).action!.id;
  const at = new Date("2026-12-04T10:00:00Z");

  it("approved, runs the change as the person once — a second tap reads the outcome", async () => {
    const id = await propose(2);
    const r = await decideAiAction(sara, id, true, defs, at);
    expect(r).toMatchObject({ ok: true, card: { status: "executed", result: "Did it 2 times." } });
    expect(ran).toEqual(["Sara:2 via ai"]);
    expect(h.rows.get(id)).toMatchObject({ status: "executed", decidedAt: at });
    expect(await decideAiAction(sara, id, true, defs, at)).toMatchObject({ ok: true, card: { status: "executed" } });
    expect(ran).toEqual(["Sara:2 via ai"]);
  });
  it("rejected, runs nothing", async () => {
    const id = await propose(2);
    expect(await decideAiAction(sara, id, false, defs, at)).toMatchObject({ ok: true, card: { status: "rejected" } });
    expect(ran).toEqual([]);
  });
  it("is the person's own card only", async () => {
    const id = await propose(2);
    expect(await decideAiAction({ id: 8, name: "Omar" } as User, id, true, defs, at)).toEqual({ ok: false, error: "That card is not there any more." });
    expect(ran).toEqual([]);
  });
  it("past the end of its day, the card expires and runs nothing", async () => {
    const id = await propose(2);
    expect(await decideAiAction(sara, id, true, defs, new Date("2026-12-04T22:00:01Z"))).toMatchObject({ ok: true, card: { status: "expired" } });
    expect(ran).toEqual([]);
  });
  it("when the data changed since the card was made, the card is out of date and runs nothing", async () => {
    const id = await propose(2);
    data = "v2";
    expect(await decideAiAction(sara, id, true, defs, at)).toMatchObject({ ok: true, card: { status: "stale", error: "The data changed." } });
    expect(ran).toEqual([]);
  });
  it("a refusal of the change is kept on the card as its failure", async () => {
    const id = await propose(4);
    expect(await decideAiAction(sara, id, true, defs, at)).toMatchObject({ ok: true, card: { status: "failed", error: "The planner refused it." } });
  });
  it("runs nothing while the owner pauses the assistant's changes, or once the person lost the screen — and the card still waits", async () => {
    const id = await propose(2);
    h.paused = true;
    expect(await decideAiAction(sara, id, true, defs, at)).toMatchObject({ ok: false, error: expect.stringContaining("paused") });
    h.paused = false;
    h.visible = false;
    expect(await decideAiAction(sara, id, true, defs, at)).toMatchObject({ ok: false, error: expect.stringContaining("no longer has the assistant") });
    h.visible = true;
    h.hidden.add("planning");
    expect(await decideAiAction(sara, id, true, defs, at)).toMatchObject({ ok: false, error: expect.stringContaining("no longer has the screen") });
    expect(h.rows.get(id)?.status).toBe("proposed");
    expect(ran).toEqual([]);
  });
});

describe("ADR 0061: the person's own rights", () => {
  const keyed: ActionDef<{ n: number }> = { ...def, name: "propose_record", tabs: undefined, access: "papers.record" };
  const keyedTool = proposeTool(keyed);
  const keyedDefs = new Map<string, AnyActionDef>([[keyed.name, keyed]]);
  it("a change whose key the person does not hold is not prepared for them", async () => {
    const r = await keyedTool.run({ n: 2 }, ctx);
    expect(r).toMatchObject({ ok: false, text: expect.stringContaining("Not among your rights") });
    expect(h.rows.size).toBe(0);
  });
  it("prepared while they held the key, it runs nothing once they lost it", async () => {
    h.keys.add("report.record");
    const id = (await keyedTool.run({ n: 2 }, ctx)).action!.id;
    h.keys.clear();
    expect(await decideAiAction(sara, id, true, keyedDefs, new Date("2026-12-04T10:00:00Z"))).toMatchObject({ ok: false, error: expect.stringContaining("Not among your rights") });
    expect(ran).toEqual([]);
    h.keys.add("report.record");
    expect(await decideAiAction(sara, id, true, keyedDefs, new Date("2026-12-04T10:00:00Z"))).toMatchObject({ ok: true, card: { status: "executed" } });
    expect(ran).toEqual(["Sara:2 via ai"]);
  });
});

describe("what the assistant hears at the next question", () => {
  it("each decision once it is made — a card left past its day as expired, a run that never reported back as failed", async () => {
    const decided = (await tool.run({ n: 2 }, ctx)).action!.id;
    const untouched = (await tool.run({ n: 3 }, ctx)).action!.id;
    const stuck = (await tool.run({ n: 1 }, ctx)).action!.id;
    const waiting = (await tool.run({ n: 5 }, ctx)).action!.id;
    await decideAiAction(sara, decided, false, defs, new Date("2026-12-04T10:00:00Z"));
    Object.assign(h.rows.get(stuck)!, { status: "executing", decidedAt: new Date("2026-12-04T10:00:00Z") });
    h.rows.get(waiting)!.expiresAt = new Date("2026-12-05T22:00:00Z");
    const r = await unreportedActions(3, new Date("2026-12-05T08:00:00Z"));
    expect(r.ids.sort()).toEqual([decided, untouched, stuck].sort());
    expect(r.note).toContain(`#${decided} Do it 2 times: rejected by the person.`);
    expect(r.note).toContain(`#${untouched} Do it 3 times: expired without a decision.`);
    expect(r.note).toContain(`#${stuck} Do it 1 times: approved, but it failed — The change did not report back`);
    expect(h.rows.get(waiting)?.status).toBe("proposed");
  });
  it("a reopened chat shows each card under its call, settled the same way", async () => {
    const id = (await tool.run({ n: 2 }, ctx)).action!.id;
    const cards = await chatActions(3, new Date("2026-12-05T08:00:00Z"));
    expect(cards.get("toolu_1")).toMatchObject({ id, status: "expired" });
  });
});
