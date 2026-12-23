import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@prisma/client";
import type { ActionDef, Proposal, ToolCtx } from "@/lib/server/ai/tools/types";

// A machine stop is recorded once (ADR 0133) on a real PostgreSQL: the same machine, day and shift asks when one of the
// two stops has no clock time, from the page's writes and from the API's cards, and is saved with the person's yes; two
// at the same moment leave one. A machine of each line.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const beda = { id: 1, name: "Beda", isOwner: true } as User;
vi.mock("@/lib/server/auth", () => ({ hiddenTabsOf: () => new Set(), hasPerm: () => true, getCurrentUser: async () => beda, requirePerm: async () => ({ user: beda }) }));

const LINES = [["TR", "Test laser TR", "Cut"], ["LV", "Test brake LV", "Bending"], ["MB", "Test punch MB", "Punching"]] as const;

describe.skipIf(!URL)("machine stops on a real database", () => {
  let W: typeof import("@/lib/server/downtimeWrites");
  let db: typeof import("@/lib/db").prisma;
  let card: (n: string) => ActionDef<Record<string, unknown>>;
  const ids = new Map<string, number>();
  const DAY = "2026-12-15", NEXT = "2026-12-16";
  const blank = { machineId: null, customName: null, customDept: null, customCentre: null, paper: null, startTime: null, endTime: null, isOpen: null, endDate: null, endsNextDay: null, hours: null, shift: null, reasonCode: "MECH", reason: null, anyway: null };
  type Form = import("@/lib/server/downtimeWrites").AddStopForm;
  const stop = (name: string, o: Partial<Form> = {}): Form => ({ ...blank, date: DAY, machineId: String(ids.get(name)), hours: "2", shift: "Day", ...o });
  const timed = (startTime: string, endTime: string | null, endDate: string | null = null): Partial<Form> => ({ startTime, endTime, endDate, isOpen: String(!endTime), hours: null, shift: null });
  const asks = { code: "conflict", message: expect.stringMatching(/^Possible repeat: /) };
  /** Saved with the person's yes to the question asked. */
  const yes = async (f: Form) => W.addStop({ ...f, anyway: (await W.reviewAddStop(f)).repeats });
  const edit = async (id: number, { said, ...o }: Partial<Form> & { said?: boolean }) => {
    const r = await db.machineDowntime.findUniqueOrThrow({ where: { id } });
    const before = { hours: r.hours, isOpen: r.isOpen, endDate: r.endDate?.toISOString().slice(0, 10) ?? null, reasonCode: r.reasonCode, reason: r.reason, startTime: r.startTime, endTime: r.endTime, endsNextDay: r.endsNextDay };
    const f = { ...blank, id, before: JSON.stringify(before), startTime: r.startTime, endTime: r.endTime, endDate: before.endDate, hours: String(r.hours), shift: r.shift, reasonCode: r.reasonCode, reason: r.reason, ...o };
    return W.updateStop({ ...f, anyway: said ? (await W.reviewUpdateStop(f)).repeats : null });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    W = await import("@/lib/server/downtimeWrites");
    db = (await import("@/lib/db")).prisma;
    const { AI_ACTIONS } = await import("@/lib/server/ai/tools");
    card = (n) => AI_ACTIONS.get(n) as ActionDef<Record<string, unknown>>;
    for (const [, name, dept] of LINES) ids.set(name, (await db.machine.upsert({ where: { name }, update: {}, create: { name, dept, code: `T-${dept}` } })).id);
  }, 60_000);
  beforeEach(async () => { await db.machineDowntime.deleteMany(); });
  afterAll(async () => {
    await db?.machineDowntime.deleteMany();
    await db?.machine.deleteMany({ where: { name: { in: LINES.map(([, n]) => n) } } });
    await db?.$disconnect();
  });

  it.each(LINES)("%s: the same stop twice at the same moment is recorded once, and again with the yes", async (_l, name) => {
    const both = await Promise.allSettled([W.addStop(stop(name)), W.addStop(stop(name))]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.machineDowntime.count()).toBe(99);
    await expect(W.addStop(stop(name, { hours: "5", reasonCode: "ELEC" }))).rejects.toMatchObject(asks);
    expect(await W.reviewAddStop(stop(name))).toEqual({ refused: null, repeats: `Possible repeat: ${name} already has a stop on ${DAY} Day shift, 2 h, no clock time (Breakdown — mechanical).` });
    await W.addStop(stop(name, { shift: "Night" }));
    await yes(stop(name));
    expect(await db.machineDowntime.count()).toBe(3);
    // the yes was to a question of one stop: now two are recorded, both named
    await expect(W.addStop(stop(name, { anyway: `Possible repeat: ${name} already has a stop on ${DAY} Day shift, 2 h, no clock time (Breakdown — mechanical).` }))).rejects.toMatchObject({ ...asks, message: expect.stringContaining(" and on ") });
  });

  it("a clock time beside none: 02:00 is the night before, a long stop every shift it covers; an overlap is still refused", async () => {
    const [, name] = LINES[0];
    await W.addStop(stop(name, { shift: "Night" }));
    await expect(W.addStop(stop(name, { date: NEXT, ...timed("02:00", "03:00") }))).rejects.toMatchObject(asks);
    await expect(W.addStop(stop(name, timed("10:00", "11:00", NEXT)))).rejects.toMatchObject(asks);
    await W.addStop(stop(name, timed("10:00", "11:00")));
    await expect(W.addStop(stop(name, { ...timed("10:30", "10:40"), anyway: "Possible repeat" }))).rejects.toMatchObject({ message: expect.stringMatching(/overlapping/) });
  });

  it("equipment typed off the list with a machine's name (or code) and department is that machine", async () => {
    const [, name, dept] = LINES[2], typed = { machineId: "custom", customDept: dept };
    await W.addStop(stop(name));
    await expect(W.addStop({ ...stop(name), ...typed, customName: name.toUpperCase() })).rejects.toMatchObject(asks);
    await expect(W.addStop({ ...stop(name), ...typed, customName: `t-${dept}` })).rejects.toMatchObject(asks);
    await W.addStop({ ...stop(name), ...typed, customName: "Air compressor" });
    await db.machineDowntime.deleteMany();
    await W.addStop({ ...stop(name), ...typed, customName: name });
    await expect(W.addStop(stop(name))).rejects.toMatchObject(asks);
  });

  it("an edit or an end asks only about a stop it did not meet before; its reason alone never", async () => {
    const [, name] = LINES[1];
    const a = await W.addStop(stop(name)), b = await yes(stop(name)), night = await W.addStop(stop(name, { shift: "Night" }));
    await edit(b.id, { hours: "3" }); // agreed with a already
    await edit(a.id, { reasonCode: "ELEC", reason: "motor" });
    await expect(edit(b.id, { shift: "Night" })).rejects.toMatchObject(asks);
    await edit(b.id, { shift: "Night", said: true });
    // an open stop meets its start's shift; ended, every shift it covered
    await db.machineDowntime.deleteMany({ where: { id: { not: night.id } } });
    const open = await W.addStop(stop(name, timed("10:00", null)));
    await expect(edit(open.id, { endTime: "20:00", endDate: DAY, isOpen: "false" })).rejects.toMatchObject(asks);
    await edit(open.id, { endTime: "20:00", endDate: DAY, isOpen: "false", said: true });
    expect(await db.machineDowntime.findUnique({ where: { id: open.id } })).toMatchObject({ isOpen: false, endTime: "20:00" });
  });

  it.each(LINES)("%s: the three cards ask, naming the stop recorded, and save with the yes", async (_l, name) => {
    const ctx = { user: beda, hidden: new Set(), now: new Date("2026-12-20T08:00:00Z"), todayISO: "2026-12-20" } as unknown as ToolCtx;
    const run = async (n: string, input: Record<string, unknown>) => {
      expect(await card(n).prepare(input, ctx)).toMatch(/^Possible repeat: .* already has a stop on 2026-12-15 .*record_anyway/);
      const yes = { ...input, record_anyway: true }, p = (await card(n).prepare(yes, ctx)) as Proposal;
      expect(p.changes.at(-1)).toMatchObject({ label: "Saved anyway", after: expect.stringMatching(/^Possible repeat/) });
      await card(n).execute(yes, beda, p.snapshot);
    };
    await W.addStop(stop(name));
    await run("propose_machine_stop", { day: DAY, machine: name, hours: 2, shift: "Day", reason_code: "MECH" });
    const night = await W.addStop(stop(name, { shift: "Night" }));
    await run("propose_stop_fix", { stop_id: night.id, hours: 2, shift: "Day" });
    await db.machineDowntime.updateMany({ where: { id: night.id }, data: { shift: "Night" } });
    await db.machineDowntime.deleteMany({ where: { id: { not: night.id } } });
    const open = await W.addStop(stop(name, timed("10:00", null)));
    await run("propose_stop_end", { stop_id: open.id, end: "20:00" });
    // a yes to a question the card did not ask is no yes to one that came up since
    await db.machineDowntime.deleteMany();
    const early = { day: DAY, machine: name, hours: 2, shift: "Day", reason_code: "MECH", record_anyway: true }, p = (await card("propose_machine_stop").prepare(early, ctx)) as Proposal;
    await W.addStop(stop(name));
    await expect(card("propose_machine_stop").execute(early, beda, p.snapshot)).rejects.toMatchObject(asks);
    const seen = (await card("propose_machine_stop").prepare(early, ctx)) as Proposal;
    await yes(stop(name, { hours: "1" }));
    await expect(card("propose_machine_stop").execute(early, beda, seen.snapshot)).rejects.toMatchObject(asks);
  });
});
