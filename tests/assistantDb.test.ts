import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Block, Message, Provider, Said } from "@/lib/server/assistant/provider";

// The assistant from a question to its answer (ADR 0142) on a real PostgreSQL, with a stand-in for the model: what goes
// out holds no real name, an answer with a figure of its own is not shown, the month's limit and the stop hold, and a
// talk goes on letter for letter. Runs only with TRACKING_TEST_DATABASE_URL (docs/testing.md).
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("no request"); } }));
const ORDER = "40999-777";
const days = vi.hoisted(() => ({ now: [] as number[], read: [] as Record<string, string>[] }));
vi.mock("@/lib/server/tracking", async (real) => ({ ...(await real<object>()), recordedDays: async () => days.now }));
vi.mock("@/lib/server/reports/view", () => ({
  sourceRead: async (id: string, sp: Record<string, string>) => days.read.push({ id, ...sp }) && ({
    args: { day: "2026-12-26", from: sp.from ?? "2026-12-26", to: sp.to ?? "2026-12-26", shift: "full", month: "", months: [], missingDay: null, days: ["2026-12-26"] },
    rows: id === "orders" ? [{ mo: ORDER, line: "TR", status: "Delayed", remaining: 596, due: "2026-12-20" }] : [],
  }),
}));

const USED = { read: 1000, written: 100, kept: 0, again: 0 };
const text = (t: string): Said => ({ content: [{ type: "thinking", thinking: "", signature: "z", a: 1 } as Block, { type: "text", text: t }], stop: "end_turn", used: USED });
const call = (name: string, input: unknown): Said => ({ content: [{ type: "tool_use", id: "t1", name, input }], stop: "tool_use", used: USED });

// The first question loads the pages' reads it stands on, which takes seconds on a cold machine.
describe.skipIf(!URL)("ADR 0142: a question to the assistant", { timeout: 40_000 }, () => {
  let db: typeof import("@/lib/db").prisma;
  let T: typeof import("@/lib/server/assistant/talks");
  let owner: number, other: number;
  const asked: Message[][] = [];
  /** A model that says these, one after the other. */
  const model = (...says: (Said | (() => Said | Promise<Said>))[]): Provider => ({
    model: "claude-sonnet-5-6", effort: "medium",
    say: async ({ messages }) => { asked.push(structuredClone(messages) as Message[]); const s = says.shift()!; return typeof s === "function" ? s() : s; },
  });
  const ask = async (p: Provider, question: string, talk: number | null = null, more = false) => {
    const { ask: a, talk: t } = await T.ask(owner, { talk, question, more, place: "/orders?line=TR" }, p);
    await vi.waitFor(async () => expect((await T.askOf(owner, a.id))!.state).not.toBe("working"), { timeout: 30_000 });
    return { talk: t, ...(await T.askOf(owner, a.id))! };
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    process.env.ASSISTANT_URL = "http://relay"; process.env.ASSISTANT_SECRET = "x";
    db = (await import("@/lib/db")).prisma;
    T = await import("@/lib/server/assistant/talks");
    const make = async (name: string, isOwner: boolean) => (await db.user.create({ data: { email: `${name}-${Date.now()}@x.co`, name, passwordHash: "x:y", isOwner, isAdmin: isOwner } })).id;
    owner = (await db.user.findFirst({ where: { isOwner: true } }))?.id ?? (await make("Owner", true));
    other = await make("Other", false);
    // an empty database holds no inputs yet, and a paper is recorded beside them
    await db.trackMeta.upsert({ where: { id: 1 }, update: {}, create: { id: 1, rd: 46364, shift: "Shift: Day + Night", source: "file", rows: 1, engineVer: "test", importedAt: new Date() } });
  });
  beforeEach(async () => {
    asked.length = 0; days.now = [];
    await db.assistantTalk.deleteMany(); await db.assistantSpend.deleteMany();
    await db.assistantSetup.update({ where: { id: 1 }, data: { monthMost: 50, trouble: "" } });
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("reads, answers with the real figures, and sends out no order number", async () => {
    const r = await ask(model(call("ask_rows", { set: "orders", show: ["mo", "remaining"] }), () => text(`[[O1]] still has [[${/(a\d+)=596/.exec(JSON.stringify(asked.at(-1)))![1]}]] units.\n\nNext: Why [[O1]]? | 12 more?\nTitle: The late order`)), `ليه ${ORDER} متأخر؟`);
    expect(r).toMatchObject({ state: "done", why: null });
    expect(r.answer).toMatchObject({ text: `${ORDER} still has 596 units.`, next: [`Why ${ORDER}?`], orders: [ORDER], sources: [{ href: "/orders?view=order" }] });
    expect(JSON.stringify(asked)).not.toContain("40999");
    expect(await T.talksOf(owner)).toMatchObject([{ title: "The late order", busy: false }]);
    expect(await db.assistantSpend.findMany()).toMatchObject([{ asks: 1 }]);
    expect(Number((await db.assistantAsk.findFirstOrThrow()).cost)).toBeCloseTo(0.006);
  });

  it("asks back with choices, and keeps what the person taught it at once (#1384, #1410)", async () => {
    const { keptOfUser, keep, forget } = await import("@/lib/server/assistant/kept");
    await db.assistantKept.deleteMany();
    const back = await ask(model(call("ask_rows", { set: "orders", show: ["mo"] }), ...Array.from({ length: 3 }, () => text("Which one?\n\nChoices: [[O1]] | 12"))), "this one", null);
    // a choice with a figure of its own goes back to be written again
    expect(back).toMatchObject({ state: "failed", why: "unsure" });
    const r = await ask(model(call("ask_rows", { set: "orders", show: ["mo"] }), text("Which one?\n\nChoices: [[O1]] :: the late one | Another\nNext: a | b")), "this one");
    expect(r.answer).toMatchObject({ text: "Which one?", choices: [{ label: ORDER, note: "the late one" }, { label: "Another" }], next: [] });

    const k = await ask(model(call("remember", { kind: "word", name: "the big one", words: "means [[O1]]" }), text("Fine.")), `the big one means ${ORDER}`, r.talk);
    expect(k.answer!.noted).toMatchObject([{ did: "kept", now: { name: "the big one", words: `means ${ORDER}` }, was: null }]);
    expect(await keptOfUser(owner)).toMatchObject([{ kind: "word", name: "the big one", words: `means ${ORDER}` }]);
    expect(await db.auditLog.count({ where: { table: "AssistantKept", action: "insert" } })).toBeGreaterThan(0);

    asked.length = 0;
    const one = await ask(model(text("Fine.")), "hello"), told = JSON.stringify(asked);
    expect(told).toContain("Kept of this person"); expect(told).not.toContain(ORDER);
    asked.length = 0;
    await ask(model(text("Fine.")), "again", one.talk);
    expect(JSON.stringify(asked[0].at(-1))).not.toContain("Kept of this person");
    // theirs alone, one of a name, and gone when removed
    const [mine] = await keptOfUser(owner);
    await expect(forget(other, mine.id)).rejects.toThrow(/not kept any more/);
    expect(await keep(owner, { kind: "word", name: "The Big One", words: "another" })).toHaveLength(1);
    expect(await forget(owner, mine.id)).toEqual([]);
  });

  it("builds a memory by itself: no figure in it, the new over the old, nothing of an answer not shown (#1410)", async () => {
    const { keptOfUser, keep, forget, takeBack } = await import("@/lib/server/assistant/kept"), { NOTICED_MOST } = await import("@/lib/domain/assistant/kept");
    await db.assistantKept.deleteMany();
    const note = (words: string, more: object = {}) => call("remember", { kind: "habit", name: "Late first", words, ...more });
    const left = async () => (await keptOfUser(owner)).map((k) => [k.kind, k.name, k.words]);
    // a figure of the records is refused, bare or in brackets, and so is a number nobody said
    const figure = () => /(a\d+)=596/.exec(JSON.stringify(asked.at(-1)))![1];
    await ask(model(call("ask_rows", { set: "orders", show: ["mo", "remaining"] }), () => note(`has [[${figure()}]] left`), () => note(`has ${figure()} left`), note("wants the first 7"), note("wants twenty of them"), text("Fine.")), "late?");
    expect(await left()).toEqual([]);
    expect(JSON.stringify(asked.at(-1)).match(/read anew each time/g)).toHaveLength(4);
    // nothing is kept of an answer that is not shown
    await ask(model(note("wants the late ones first"), text("12"), text("12"), text("12")), "late?");
    expect(await left()).toEqual([]);
    const one = await ask(model(note("wants the first 5"), text("Fine.")), "the first 5 late ones");
    expect(await left()).toEqual([["habit", "Late first", "wants the first 5"]]);
    // what he says now goes over it, under another name and kind too, and the line can take it back
    const two = await ask(model(call("remember", { kind: "manner", name: "Stopped first", words: "the stopped ones first", old: "late first" }), text("Fine.")), "no, the stopped ones first", one.talk);
    expect(await left()).toEqual([["manner", "Stopped first", "the stopped ones first"]]);
    expect(two.answer!.noted).toMatchObject([{ did: "changed", was: { kind: "habit", name: "Late first" } }]);
    await expect(takeBack(other, two.id, 0)).rejects.toThrow(/not kept any more/);
    await takeBack(owner, two.id, 0); await takeBack(owner, two.id, 0);
    expect((await T.askOf(owner, two.id))!.answer!.noted).toMatchObject([{ undone: true }]);
    expect(await left()).toEqual([["habit", "Late first", "wants the first 5"]]);
    // the talk hears that it was taken back
    asked.length = 0;
    await ask(model(text("Fine.")), "and now?", two.talk);
    expect(asked[0].at(-1)!.content).toMatch(/Kept of this person[^]*"Late first": wants the first 5/);
    // a new talk is told what was asked in the others, with no real name
    await ask(model(text("Fine.")), `where is ${ORDER}`);
    asked.length = 0;
    const last = await ask(model(call("remember", { kind: "habit", name: "Late first", forget: true }), text("Fine.")), "forget that");
    expect(asked[0].at(-1)!.content).toMatch(/Asked lately in their other talks[^]*- where is O\d[^]*The question now:\nforget that/);
    expect(last.answer!.noted).toMatchObject([{ did: "removed", was: { name: "Late first" } }]);
    expect(await left()).toEqual([]);
    // what it noticed stays short: the oldest makes room, and what the person told it stays
    await keep(owner, { kind: "decision", name: "d", words: "d" });
    for (let i = 0; i < NOTICED_MOST; i++) await keep(owner, { kind: "habit", name: `h${i}`, words: "x" });
    await ask(model(call("remember", { kind: "follow", name: "new", words: "the late ones" }), text("Fine.")), "x");
    const names = (await left()).map((k) => k[1]);
    expect(names).toHaveLength(NOTICED_MOST + 1); expect(names).not.toContain("h0"); expect(names).toEqual(expect.arrayContaining(["d", "h1", "new"]));
    // taken back, the one that made room stands again; one changed since is not touched
    const full = await ask(model(call("remember", { kind: "follow", name: "newer", words: "x" }), text("Fine.")), "x");
    expect(full.answer!.noted![0].out).toMatchObject({ name: "h1" });
    await takeBack(owner, full.id, 0);
    expect((await left()).map((k) => k[1])).toEqual(expect.arrayContaining(["h1", "new"]));
    const [h2] = (await keptOfUser(owner)).filter((k) => k.name === "h2");
    await forget(owner, h2.id);
    const late = await ask(model(call("remember", { kind: "follow", name: "mine", words: "x" }), text("Fine.")), "x");
    await keep(owner, { kind: "follow", name: "mine", words: "changed by hand" });
    await expect(takeBack(owner, late.id, 0)).rejects.toThrow(/changed since/);
    await db.assistantKept.deleteMany();
  });

  it("shows no answer that writes a figure itself: it is asked again, and after the third try there is none", async () => {
    expect((await ask(model(text("596 units."), text("Nothing is late.")), "late?")).answer!.text).toBe("Nothing is late.");
    expect(JSON.stringify(asked[1].at(-1))).toMatch(/written by hand/);
    expect(await ask(model(text("596"), text("twenty"), text("عشرين")), "late?")).toMatchObject({ state: "failed", why: "unsure", answer: null });
  });

  it("is told with each question what is new for this person, counted from the papers that were in (#1362)", async () => {
    const { newSince } = await import("@/lib/server/assistant/since"), { factoryDayISO, serialOf } = await import("@/lib/domain/dates"), { addDaysISO } = await import("@/lib/domain/dateSlicer");
    const now = new Date(), ago = (days: number) => new Date(now.getTime() - days * 86_400_000), day = (n: number) => addDaysISO(factoryDayISO(now), -n);
    await db.$executeRawUnsafe(`TRUNCATE "TrackRow" RESTART IDENTITY CASCADE`); // what another test of this database left
    days.now = [2, 4].map((n) => serialOf(day(n))!);
    const past = async (userId: number, at: Date, state = "done") => db.assistantTalk.create({ data: { userId, title: "x", asks: { create: { question: "q", state, createdAt: at } } } });
    await past(other, ago(1)); await past(owner, ago(1), "failed"); // another person's, and one that got no answer
    await ask(model(text("Nothing.")), "what is new?");
    expect(JSON.stringify(asked.at(-1))).not.toMatch(/asked you last/); // today's own questions are no "last time"
    expect(await newSince(owner, now)).toEqual({ asked: null, from: day(2), to: day(2) });
    await past(owner, ago(3));
    expect(await newSince(owner, now)).toEqual({ asked: day(3), from: day(3), to: day(2) });
    // asked on a day whose own papers and those before it were not in yet: from the newest day that was
    const row = (d: number, at: Date) => ({ tab: "log", rowNo: 990_000 + d, cells: [serialOf(day(d))!], recordedAt: at });
    await db.trackRow.createMany({ data: [row(6, ago(5)), row(4, ago(1))] });
    try { expect(await newSince(owner, now)).toMatchObject({ asked: day(3), from: day(6) }); } finally { await db.trackRow.deleteMany({ where: { tab: "log", rowNo: { gte: 990_000, lt: 990_100 } } }); }
    // his last day had papers when he asked, and one of an earlier day came in after
    await db.trackRow.createMany({ data: [row(3, ago(3.5)), row(7, ago(1))] });
    try { expect(await newSince(owner, now)).toMatchObject({ asked: day(3), from: day(7) }); } finally { await db.trackRow.deleteMany({ where: { tab: "log", rowNo: { gte: 990_000, lt: 990_100 } } }); }
    const { talk } = await ask(model(text("Nothing.")), "what is new?");
    await ask(model(text("Nothing.")), "and now?", talk);
    expect(asked.at(-1)!.at(-1)!.content).toMatch(/asked you last on a\d+=.* orderFollow from a\d+=.* to a\d+=/);
    await db.assistantAsk.updateMany({ where: { createdAt: { lt: ago(1) } }, data: { createdAt: ago(90) } });
    expect((await newSince(owner, now))!.from).toBe(day(32)); // no farther back than a report reads
  });

  it("reads since a day up to the last recorded one, and a day alone as that day", async () => {
    const { serialOf } = await import("@/lib/domain/dates"), read = async (input: object) => { days.read = []; await ask(model(call("ask_rows", { set: "orderFollow", ...input }), text("Nothing.")), "new?"); return days.read[0]; };
    days.now = ["2026-12-26", "2026-12-25"].map((d) => serialOf(d)!);
    expect(await read({ from: "2026-12-24" })).toMatchObject({ from: "2026-12-24", to: "2026-12-26" });
    expect(await read({ from: "2026-12-24", to: "2026-12-24" })).toMatchObject({ from: "2026-12-24", to: "2026-12-24" });
    expect(await read({ day: "2026-12-24" })).toMatchObject({ from: "2026-12-24", to: "2026-12-24" });
  });

  it("goes on with the talk letter for letter, and a failed question leaves no trace in it", async () => {
    const one = await ask(model(text("Nothing is late.")), "late?");
    await ask(model({ ...text("x"), stop: "refusal" }), "something else", one.talk);
    await ask(model(text("Still nothing.")), "More detail", one.talk, true);
    const last = asked.at(-1)!;
    expect(last).toHaveLength(3);
    expect(JSON.stringify(last.slice(0, 1))).toBe(JSON.stringify(asked[0]));
    expect(JSON.stringify(last[1].content)).toBe(JSON.stringify(text("Nothing is late.").content));
    expect(last[2].content).toMatch(/more detail on your last answer/);
    expect((await T.talkOf(owner, one.talk))!.asks.map((a) => a.state)).toEqual(["done", "failed", "done"]);
  });

  it("stops at the month's limit, also between two steps", async () => {
    await db.assistantSetup.update({ where: { id: 1 }, data: { monthMost: 0.01 } });
    expect(await ask(model({ ...call("explain", { words: "late" }), used: { ...USED, read: 9000 } }, text("x")), "why late?")).toMatchObject({ state: "failed", why: "month" });
    await expect(T.ask(owner, { talk: null, question: "late?", more: false, place: "" }, model())).rejects.toThrow(/حد الشهر/);
    expect(await T.assistantState()).toMatchObject({ blocked: expect.stringMatching(/حد الشهر/) });
  });

  it("prepares a change and saves nothing before the press; the press saves it once, and the next question knows", async () => {
    const { decideCard } = await import("@/lib/server/assistant/cards"), { actingAs } = await import("@/lib/server/auth");
    // the press of the signed-in person
    const press = (who: number, card: number, save: boolean) => actingAs(who, (user) => decideCard(user, card, save));
    const machine = await db.machine.create({ data: { name: `Card Press ${Date.now()}`, dept: "Cut" } });
    const stops = () => db.machineDowntime.count({ where: { machineId: machine.id } });
    const stop = { day: "2026-12-20", machine: machine.name, hours: 2, shift: "Day", reason_code: "MATERIAL", note: "مستني O1" };
    try {
      // the order in the note goes out as its symbol, comes back bare as it stood in the question, and is kept by its name
      const r = await ask(model(call("prepare_machine_stop", stop), text("The stop is ready. It is saved when you press.")), `سجل وقفة، مستني ${ORDER}`);
      expect(r).toMatchObject({ state: "done", cards: [{ state: "waiting", save: "Record the stop", error: "" }] });
      expect(JSON.stringify(r.cards)).toContain(ORDER);
      expect(JSON.stringify(asked)).not.toContain("40999");
      expect(await stops()).toBe(0);
      const card = r.cards[0].id;
      await expect(press(other, card, true)).rejects.toThrow(/not there/);
      expect(await press(owner, card, true)).toMatchObject({ state: "done" });
      expect(await press(owner, card, true)).toMatchObject({ state: "done" });
      expect(await stops()).toBe(1);
      // the same stop once more is asked about, and no card comes of it
      const two = await ask(model(call("prepare_machine_stop", stop), text("One like it is recorded already. Is it another one?")), "تاني", r.talk);
      expect(two.cards).toEqual([]);
      expect(asked.at(-2)!.at(-1)!.content).toMatch(/you prepared in this talk: Stop on .*: saved/);
      const left = await ask(model(call("prepare_machine_stop", { ...stop, record_anyway: true }), text("Ready.")), "آه", r.talk);
      expect(await press(owner, left.cards[0].id, false)).toMatchObject({ state: "discarded" });
      expect(await stops()).toBe(1);
    } finally {
      await db.machineDowntime.deleteMany({ where: { machineId: machine.id } });
      await db.aiAction.deleteMany({ where: { userId: owner, toolUseId: { startsWith: "asst_" } } });
      await db.machine.delete({ where: { id: machine.id } });
    }
  });

  it("reads a photo, shows its rows, takes one put right, and records them with the photo at the press (#1372)", async () => {
    const { decideCard, mendCard } = await import("@/lib/server/assistant/cards"), { keepPaper } = await import("@/lib/server/assistant/papers"), { actingAs } = await import("@/lib/server/auth");
    const me = (await actingAs(owner, async (user) => user))!, png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from(`paper ${Date.now()}`)]);
    const file = await keepPaper(me, png, "night.png"), day = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    await expect(T.ask(other, { talk: null, question: "x", more: false, place: "", files: [file.id] }, model())).rejects.toThrow(/not kept/);
    const send = async (p: Provider, question: string, files: number[], talk: number | null = null) => {
      const { ask: a, talk: t } = await T.ask(owner, { talk, question, more: false, place: "", files }, p);
      await vi.waitFor(async () => expect((await T.askOf(owner, a.id))!.state).not.toBe("working"), { timeout: 15_000 });
      return { talk: t, ...(await T.askOf(owner, a.id))! };
    };
    const extra = (qty: number, item: string, more = {}) => ({ line: "TR", stage: "Cutting", item, qty, kind: "Extra part", ...more });
    const rows = { day, shift: "Day", paper: "P1", extra: [extra(4, "Logo plate"), extra(7, "Wire mesh", { note: "7 or 1", mo: "O1" })] };
    const before = await db.trackRow.count({ where: { tab: "extra" } });
    try {
      const wrong = await send(model(call("prepare_records", { ...rows, paper: "P9" }), text("Send the paper.")), "سجل", [file.id]);
      expect(wrong.cards).toEqual([]);
      const r = await send(model(call("prepare_records", rows), text("The rows are ready.")), `سجل الورقة، لـ ${ORDER}`, [file.id]);
      expect(r).toMatchObject({ state: "done", files: ["night.png"], cards: [{ state: "waiting", save: "Record them", paper: { day, shift: "Day", rows: [{ kind: "extra", at: 0, cells: { qty: "4", item: "Logo plate" }, looks: [] }, { cells: { mo: ORDER } }] } }] });
      expect(r.cards[0].paper!.photo).toMatch(/^\/uploads\/papers\/[a-f0-9]{64}\.png$/);
      // the model saw the picture itself; the kept talk holds its number alone
      expect(JSON.stringify(asked.at(-1)![0].content)).toContain(png.toString("base64"));
      const said = (await db.assistantTalk.findUniqueOrThrow({ where: { id: r.talk } })).said;
      expect(said).toContain(`{"type":"app_file","id":${file.id}}`);
      expect(said).not.toContain(png.toString("base64"));
      const press = (card: number) => actingAs(owner, (user) => decideCard(user, card, true)), first = r.cards[0].id;
      await expect(mendCard(await db.user.findUniqueOrThrow({ where: { id: other } }), first, { kind: "extra", at: 1, cells: null })).rejects.toThrow(/not there/);
      await expect(mendCard(me, first, { kind: "extra", at: 1, cells: { qty: "many" } })).rejects.toThrow(/is a number/);
      const mended = await mendCard(me, first, { kind: "extra", at: 1, cells: { qty: "1" } });
      expect(mended).toMatchObject({ state: "waiting", paper: { rows: [{}, { cells: { qty: "1", item: "Wire mesh" } }] } });
      expect((await T.askOf(owner, r.id))!.cards.map((c) => c.id)).toEqual([mended.id]);
      await expect(press(first)).rejects.toThrow(/not there/); // the old one is gone with its button
      expect(await db.trackRow.count({ where: { tab: "extra" } })).toBe(before);
      expect(await press(mended.id)).toMatchObject({ state: "done" });
      expect(await db.trackRow.count({ where: { tab: "extra" } })).toBe(before + 2);
      const kept = await db.trackRecording.findFirstOrThrow({ orderBy: { id: "desc" } });
      expect(kept).toMatchObject({ files: [{ name: "night.png" }], text: expect.stringContaining(ORDER) });
      // the same rows from another file: the review asks, the person says yes, and then they are recorded
      const again = await keepPaper(me, Buffer.concat([png, Buffer.from("2")]), "night.png");
      const two = await send(model(call("prepare_records", { ...rows, extra: [extra(40, "Logo plate"), extra(2, "Wire mesh", { date: day, shift: "Night" })] }), call("prepare_records", { ...rows, extra: [extra(40, "Logo plate")] }), text("Ready.")), `تاني لـ ${ORDER}`, [again.id]);
      expect(JSON.stringify(asked.at(-1)!.at(-1))).toMatch(/has a card already, with rows of another day or shift/);
      expect(two.cards).toMatchObject([{ paper: { rows: [{ cells: { qty: "40" } }, { when: { shift: "Night" } }] } }]);
      // put right to what is recorded already, it is held back; the person puts it back with a press (#1419)
      const held = await mendCard(me, two.cards[0].id, { kind: "extra", at: 0, cells: { qty: "4" } });
      expect(held).toMatchObject({ state: "waiting", paper: { rows: [{ held: expect.stringMatching(/recorded/i), looks: [] }, { looks: [] }] } });
      expect(held.paper!.rows[1].held).toBeUndefined();
      expect(JSON.stringify(held)).not.toMatch(/record_anyway|Tell the person/);
      const yes = await mendCard(me, held.id, { kind: "extra", at: 0, cells: null, back: true });
      expect(yes).toMatchObject({ state: "waiting", paper: { rows: [{ cells: { qty: "4" }, looks: ["Recorded anyway"] }, { looks: [] }] } });
      expect(yes.paper!.rows[0].held).toBeUndefined();
      // prepared on an earlier day: the press takes the rows again and asks for another look, and nothing is saved by it
      await db.aiAction.update({ where: { id: yes.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const anew = (await press(yes.id))!;
      expect(anew).toMatchObject({ state: "waiting", error: expect.stringMatching(/press once more/), paper: { rows: [{ cells: { qty: "4" } }, {}] } });
      expect(anew.id).not.toBe(yes.id);
      expect(await db.trackRow.count({ where: { tab: "extra" } })).toBe(before + 2);
      // two papers in one message: the one sent before holds nothing new, and the same work on two papers is recorded once
      const p1 = await keepPaper(me, Buffer.concat([png, Buffer.from("3")]), "a.png"), p2 = await keepPaper(me, Buffer.concat([png, Buffer.from("4")]), "b.png");
      const old = { ...rows, paper: "P1", extra: [extra(4, "Logo plate")] }, twin = { ...rows, extra: [extra(9, "Name plate")] };
      const many = await send(model(call("prepare_records", old), call("prepare_records", { ...twin, paper: "P2" }), text("Ready.")), "سجل دول", [p1.id, p2.id]);
      expect(many.cards).toHaveLength(2);
      expect(many.cards[0].paper!.rows).toMatchObject([{ held: expect.any(String) }]);
      expect(many.cards[1].paper!.rows[0].held).toBeUndefined();
      expect(many.answer!.given).toMatchObject([{ kind: "owed", day }]);
      // a press on a paper with nothing new records nothing
      const back = await mendCard(me, many.cards[0].id, null, { yes: true });
      expect(back.paper!.rows[0].held).toBeUndefined();
      expect(await db.trackRow.count({ where: { tab: "extra" } })).toBe(before + 2);
      // the same row on two papers of one message waits on the first; what becomes of the first moves the second (#1419)
      const { waitingPapers } = await import("@/lib/server/assistant/cards"), leave = (card: number) => actingAs(owner, (user) => decideCard(user, card, false));
      const cardsNow = async (id: number) => (await T.askOf(owner, id))!.cards, heldNow = async (id: number) => (await cardsNow(id)).map((x) => !!x.paper!.rows[0].held);
      const [q1, q2, q3] = await Promise.all(["5", "6", "7"].map((x) => keepPaper(me, Buffer.concat([png, Buffer.from(x)]), "night.png"))), plate = (paper: string, qty = 11) => call("prepare_records", { ...rows, paper, extra: [extra(qty, "Side plate")] });
      const trio = await send(model(plate("P1"), plate("P2"), text("Ready.")), "سجل دول", [q1.id, q2.id]);
      expect(await heldNow(trio.id)).toEqual([false, true]);
      expect((await waitingPapers(owner)).map((p) => p.id)).toEqual(expect.arrayContaining(trio.cards.map((x) => x.id)));
      await mendCard(me, trio.cards[0].id, { kind: "extra", at: 0, cells: { qty: "12" } });
      expect(await heldNow(trio.id)).toEqual([false, false]);
      await mendCard(me, (await cardsNow(trio.id))[0].id, { kind: "extra", at: 0, cells: { qty: "11" } });
      expect(await heldNow(trio.id)).toEqual([false, true]);
      await leave((await cardsNow(trio.id))[0].id);
      expect((await cardsNow(trio.id)).map((x) => [x.state, !!x.paper!.rows[0].held])).toEqual([["discarded", false], ["waiting", false]]);
      await leave((await cardsNow(trio.id))[1].id);
      // the paper that is saved first has the row, and the other is compared again; so for a third
      const [w1, w2, w3] = await Promise.all(["8", "9", "10"].map((x) => keepPaper(me, Buffer.concat([png, Buffer.from(x)]), "night.png"))), lid = (paper: string, qty: number, ...with_: object[]) => call("prepare_records", { ...rows, paper, extra: [...with_, extra(qty, "Lid")] });
      const pair = await send(model(lid("P1", 5, extra(21, "Side plate")), lid("P2", 3, extra(21, "Side plate")), lid("P3", 6, extra(21, "Side plate")), text("Ready.")), `سجل ${ORDER}`, [w1.id, w2.id, w3.id]);
      expect(await heldNow(pair.id)).toEqual([false, true, true]);
      const taken = (await press(pair.cards[1].id))!;
      expect(taken).toMatchObject({ state: "done", paper: { rows: [{}, {}] } });
      expect(taken.paper!.rows[0].held).toBeUndefined();
      expect(await db.trackRow.count({ where: { tab: "extra" } })).toBe(before + 4);
      expect(await heldNow(pair.id)).toEqual([true, false, true]);
      for (const x of [2, 0]) expect(await press((await cardsNow(pair.id))[x].id)).toMatchObject({ state: "done" });
      expect(await db.trackRow.count({ where: { tab: "extra" } })).toBe(before + 6);
      // said to be another work and saved first, it leaves the same row of the paper before it alone
      const [v1, v2] = await Promise.all(["11", "12"].map((x) => keepPaper(me, Buffer.concat([png, Buffer.from(x)]), "night.png")));
      const both = await send(model(lid("P1", 8, extra(31, "Side plate")), lid("P2", 9, extra(31, "Side plate")), text("Ready.")), `سجل ${ORDER}`, [v1.id, v2.id]);
      const other2 = await mendCard(me, both.cards[1].id, { kind: "extra", at: 0, cells: null, back: true });
      expect(await press(other2.id)).toMatchObject({ state: "done" });
      expect(await heldNow(both.id)).toEqual([false, false]);
      expect(await press((await cardsNow(both.id))[0].id)).toMatchObject({ state: "done" });
      expect(await db.trackRow.count({ where: { tab: "extra" } })).toBe(before + 10);
      // prepared once more by the model itself, the one after it is looked at again too, and the replaced card waits no more
      const redo = await send(model(plate("P1"), plate("P2"), plate("P1", 13), text("Ready.")), "سجل دول", [q3.id, q2.id]);
      expect(await heldNow(redo.id)).toEqual([false, false]);
      expect(redo.cards.map((x) => x.paper!.rows[0].cells.qty)).toEqual(["13", "11"]);
      expect((await waitingPapers(owner)).filter((p) => p.extra.some((x) => x.item === "Side plate"))).toHaveLength(2);
      expect(await db.trackRow.count({ where: { tab: "extra" } })).toBe(before + 10);
      // sent once more, it is said that this very file is recorded; and the talk goes on letter for letter
      await send(model(text("It is recorded already.")), "متسجلة ولا لأ؟", [file.id], r.talk);
      expect(JSON.stringify(asked.at(-1)!.at(-1))).toMatch(/P1 is the very file of a paper recorded on/);
      // a photo that is not kept any more: the talk begins anew
      await db.aiFile.delete({ where: { id: file.id } });
      await ask(model(text("Nothing.")), "late?", r.talk);
      expect(asked.at(-1)).toHaveLength(1);
    } finally {
      const mine = await db.trackRecording.findMany({ where: { text: { contains: ORDER } }, select: { id: true } });
      await db.trackRow.deleteMany({ where: { recordingId: { in: mine.map((x) => x.id) } } });
      await db.trackRecording.deleteMany({ where: { id: { in: mine.map((x) => x.id) } } });
      await db.aiAction.deleteMany({ where: { userId: owner, toolUseId: { startsWith: "asst_" } } });
      await db.aiFile.deleteMany({ where: { userId: owner, name: "night.png" } });
    }
  }, 60_000);

  it("keeps a code put right on a paper once its rows are recorded, and is told it with the next paper alone (#1427)", async () => {
    const { decideCard, mendCard } = await import("@/lib/server/assistant/cards"), { keepPaper } = await import("@/lib/server/assistant/papers"), { actingAs } = await import("@/lib/server/auth"), { keptOfUser } = await import("@/lib/server/assistant/kept");
    const me = (await actingAs(owner, async (user) => user))!, day = new Date(Date.now() - 4 * 86_400_000).toISOString().slice(0, 10), stamp = Date.now();
    const photo = (n: number) => keepPaper(me, Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from(`learn ${stamp} ${n}`)]), `l${n}.png`);
    const send = async (p: Provider, question: string, files: number[]) => {
      const { ask: a } = await T.ask(owner, { talk: null, question, more: false, place: "", files }, p);
      await vi.waitFor(async () => expect((await T.askOf(owner, a.id))!.state).not.toBe("working"), { timeout: 15_000 });
      return (await T.askOf(owner, a.id))!;
    };
    const row = (item: string, stage: string) => ({ line: "TR", stage, item, qty: 3, kind: "Extra part" }), papers = async () => (await keptOfUser(owner)).filter((k) => k.kind === "paper");
    const press = (id: number) => actingAs(owner, (user) => decideCard(user, id, true));
    try {
      const cells = (stage: string) => ({ qty: "3", item: "Learn plate", kind: "Extra part", line: "TR", stage, machine: "", mo: "", note: "" });
      const a = await send(model(call("prepare_records", { day, shift: "Day", paper: "P1", extra: [row("Taken out", "Cutting"), row("Learn plate", "Welding")] }), text("Ready.")), "سجل", [(await photo(1)).id]);
      const one = await mendCard(me, a.cards[0].id, { kind: "extra", at: 1, cells: cells("Painting") });
      // the row above it goes, another look is taken, and the correction stays with its row
      const two = await mendCard(me, one.id, { kind: "extra", at: 0, cells: null }), three = await mendCard(me, two.id, null);
      expect(three.learned).toBeUndefined();
      expect(await papers()).toEqual([]);
      expect(await press(three.id)).toMatchObject({ state: "done", learned: [{ name: "Stage Welding", words: "Painting" }] });
      expect(await papers()).toMatchObject([{ name: "Stage Welding", words: "Painting" }]);
      await send(model(text("Fine.")), "عامل إيه", []);
      expect(JSON.stringify(asked.at(-1))).not.toContain("Stage Welding");
      // told with a paper; put right the other way round, it was no rule
      const b = await send(model(call("prepare_records", { day, shift: "Night", paper: "P1", extra: [row("Learn plate", "Painting")] }), text("Ready.")), "سجل", [(await photo(2)).id]);
      expect(JSON.stringify(asked.at(-1))).toContain("Stage Welding: it was Painting");
      await press((await mendCard(me, b.cards[0].id, { kind: "extra", at: 0, cells: cells("Welding") })).id);
      expect(await papers()).toEqual([]);
    } finally {
      await db.assistantKept.deleteMany({ where: { userId: owner, kind: "paper" } });
    }
  }, 60_000);

  it("reads the open columns of production alone, whatever the query is written like (#1384)", async () => {
    const { aiRows } = await import("@/lib/server/ai/reader");
    // past the check on purpose: what the database itself holds back
    for (const q of [`SELECT note FROM "FactPaper"`, `SELECT "recordedBy" FROM "MachineDowntime"`, `SELECT name FROM "User"`, `SELECT id FROM public."User"`, `SELECT id FROM public."FactPaper"`, `SELECT id FROM public."CloseoutEntry"`, `SELECT id FROM public."AssistantKept"`, `SELECT word FROM "ts_stat"('select to_tsvector(name) from public."Us'||'er"')`, `SELECT rolpassword FROM pg_authid`]) expect(await aiRows(q, 5), q).toHaveProperty("error");
    expect(await aiRows(`SELECT ("Machine")::text AS x, current_user AS who FROM "Machine" LIMIT 1`, 5)).not.toHaveProperty("error");
    const { LOOK_TABLES } = await import("@/lib/domain/assistant/lookUp");
    for (const t of Object.keys(LOOK_TABLES)) expect(await aiRows(`SELECT count(*) AS n FROM "${t}"`, 5), t).toMatchObject({ rows: [{ n: expect.any(Number) }] });
    // a recorded row once, whatever orders it went to
    const once = `SELECT count(*) AS n, count(DISTINCT (day, "logRow")) AS d FROM "PaperRow"`, [one] = ((await aiRows(once, 5)) as { rows: { n: number; d: number }[] }).rows;
    expect(one.n).toBe(one.d);
  });

  it("a change of the app's own is made ready with a yes to it alone, and what is not on the list is refused (#1384)", async () => {
    const { decideCard } = await import("@/lib/server/assistant/cards"), me = await db.user.findUniqueOrThrow({ where: { id: owner } });
    const change = (name: string, input: unknown) => call("prepare_change", { change: name, input: JSON.stringify(input) });
    const r = await ask(model(change("propose_cards_shown", { show: false }), text("Ready.")), "turn the cards off");
    expect(r.cards).toMatchObject([{ state: "waiting" }]);
    expect((await decideCard(me, r.cards[0].id, true)).state).toBe("done");
    await expect(decideCard(await db.user.findUniqueOrThrow({ where: { id: other } }), r.cards[0].id, true)).rejects.toThrow();
    for (const no of ["propose_account_access", "propose_shift_hours", "propose_library_change"]) expect((await ask(model(change(no, {}), text("That is changed in Setup.")), "x")).cards, no).toEqual([]);
    expect((await ask(model(call("read_app", { read: "get_accounts", input: "{}" }), text("I cannot read that.")), "x")).cards).toEqual([]);
    expect(JSON.stringify(asked.at(-1))).toMatch(/is_error":true/);
    const back = await ask(model(change("propose_cards_shown", { show: true }), text("Ready.")), "turn the cards on");
    await decideCard(me, back.cards[0].id, true);
  });

  it("a card of the API is not pressed here, and an answer that is not shown leaves none to press", async () => {
    const { decideCard } = await import("@/lib/server/assistant/cards"), { actingAs } = await import("@/lib/server/auth"), me = await db.user.findUniqueOrThrow({ where: { id: owner } });
    const api = await db.aiAction.create({ data: { userId: owner, toolUseId: "api_x", tool: "propose_machine_stop", input: {}, title: "x", summary: "", changes: [], risk: "low" } });
    await expect(decideCard(me, api.id, true)).rejects.toThrow(/not there/);
    await db.aiAction.delete({ where: { id: api.id } });
    // prepared, and then no answer comes: it is not shown and cannot be pressed, though it was made
    const name = `Card Lost ${Date.now()}`, machine = await db.machine.create({ data: { name, dept: "Cut" } });
    try {
      const lost = await ask(model(call("prepare_machine_stop", { day: "2026-12-20", machine: name, hours: 1, shift: "Day", reason_code: "ELEC" }), text("5"), text("5"), text("5")), "سجل وقفة");
      expect(lost).toMatchObject({ state: "failed", cards: [] });
      const made = await db.aiAction.findFirstOrThrow({ where: { userId: owner, title: { contains: name } } });
      expect(made.status).toBe("proposed");
      await expect(decideCard(me, made.id, true)).rejects.toThrow(/not there/);
      expect(await db.machineDowntime.count({ where: { machineId: machine.id } })).toBe(0);
      // two stops of one length are two changes, and the same one twice is one; the quarter that is saved is shown
      const stop = { day: "2026-12-20", machine: name, hours: 1.33, shift: "Day", reason_code: "ELEC" };
      const both = await ask(model(call("prepare_machine_stop", stop), call("prepare_machine_stop", stop), call("prepare_machine_stop", { ...stop, reason_code: "MATERIAL" }), text("They are ready.")), "سجل وقفتين");
      expect(both.cards).toHaveLength(2);
      expect(both.cards[0].changes).toContainEqual({ field: "Duration", after: "1.25 h" });
      // over midnight: the day it ends on is the day that is saved
      const night = (await ask(model(call("prepare_machine_stop", { day: "2026-12-20", machine: name, start: "22:00", end: "02:00", reason_code: "ELEC" }), text("Ready.")), "سجل وقفة بالليل")).cards[0];
      expect(night.changes).toContainEqual({ field: "To", after: "21 Dec 02:00" });
      expect(await actingAs(owner, (user) => decideCard(user, night.id, true))).toMatchObject({ state: "done" });
      expect((await db.machineDowntime.findFirstOrThrow({ where: { machineId: machine.id } })).endDate?.toISOString()).toMatch(/^2026-12-21/);
      // an end that has not come yet is refused
      const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      expect((await ask(model(call("prepare_machine_stop", { day, machine: name, start: "08:00", end: "09:00", reason_code: "ELEC" }), text("Not possible yet.")), "بكرة")).cards).toEqual([]);
    } finally {
      await db.machineDowntime.deleteMany({ where: { machineId: machine.id } });
      await db.aiAction.deleteMany({ where: { userId: owner, toolUseId: { startsWith: "asst_" } } });
      await db.machine.delete({ where: { id: machine.id } });
    }
    const no = await ask(model(call("prepare_delay_reason", { mo: "O99", reason: "Material" }), text("5"), text("5"), text("5")), "سبب التأخير خامات");
    expect(no).toMatchObject({ state: "failed", cards: [] });
    expect(JSON.stringify(asked.at(-1))).toMatch(/no symbol of an order/);
  });

  it("a person stops it and nothing of it is shown; one question at a time", async () => {
    let go!: (s: Said) => void;
    const { ask: a } = await T.ask(owner, { talk: null, question: "late?", more: false, place: "" }, model(() => new Promise<Said>((ok) => { go = ok; })));
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    await expect(T.ask(owner, { talk: null, question: "again", more: false, place: "" }, model())).rejects.toThrow(/still answering/);
    await T.stop(owner, a.id);
    go(text("Nothing is late."));
    await vi.waitFor(async () => expect(Number((await db.assistantAsk.findFirstOrThrow()).cost)).toBeGreaterThan(0));
    await new Promise((ok) => setTimeout(ok, 100));
    expect(await T.askOf(owner, a.id)).toMatchObject({ state: "stopped", answer: null });
    expect((await db.assistantTalk.findFirstOrThrow()).said).toBe("[]");
  });

  it("ends a question that looks up without end, and one lost with its server", async () => {
    const r = await ask(model(...Array.from({ length: 12 }, () => call("explain", { words: "late" }))), "late?");
    expect(r).toMatchObject({ state: "failed", why: "steps" });
    expect(asked.length).toBeLessThanOrEqual(10);
    const lost = await db.assistantAsk.create({ data: { talkId: r.talk, question: "x", seenAt: new Date(Date.now() - 600_000) } });
    expect(await T.askOf(owner, lost.id)).toMatchObject({ state: "failed" });
  });

  it("a key that is refused is kept for Setup and gone with the next answer", async () => {
    const { Away } = await import("@/lib/server/assistant/provider");
    expect(await ask(model(() => { throw new Away("key"); }), "why late?")).toMatchObject({ why: "key" });
    expect((await T.assistantState()).trouble).toMatch(/المفتاح/);
    await ask(model(text("Nothing.")), "late?");
    expect((await T.assistantState()).trouble).toBe("");
  });

  it("a provider that refuses leaves what the app can answer by itself to the app, and nothing else", async () => {
    const { Away } = await import("@/lib/server/assistant/provider"), refused = () => model(() => { throw new Away("credit"); });
    const own = await ask(refused(), "ايه انتاجيه النهارده");
    expect(own).toMatchObject({ state: "done", why: null, answer: { own: "credit", next: [], sources: [] } });
    expect(own.answer!.text).toMatch(/\d|مفيش|الحساب/);
    expect((await T.assistantState()).trouble).toMatch(/رصيد/);
    expect(await ask(refused(), "انتاج Punch 2 النهارده")).toMatchObject({ state: "failed", why: "credit", answer: null });
  });

  it("an empty answer is asked for once more and never kept", async () => {
    const none: Said = { content: [], stop: "end_turn", used: USED };
    const r = await ask(model(none, text("Nothing.")), "late?");
    expect(r.answer!.text).toBe("Nothing.");
    expect(asked[1]).toHaveLength(1);
    expect(await ask(model({ ...none, stop: "tool_use" }, none), "late?")).toMatchObject({ state: "failed", why: "fault" });
  });

  it("a fault of ours leaves the talk its memory; what the provider does not take begins anew", async () => {
    const { Away } = await import("@/lib/server/assistant/provider");
    const { talk } = await ask(model(text("Nothing.")), "late?"), said = async () => (await db.assistantTalk.findUniqueOrThrow({ where: { id: talk } })).said;
    await ask(model(() => { throw new Error("ours"); }), "late?", talk);
    expect(await said()).toContain("Nothing.");
    await ask(model(() => { throw new Away("fault"); }), "late?", talk);
    expect(await said()).toBe("[]");
  });

  it("an answer that broke off is counted", async () => {
    const { Away } = await import("@/lib/server/assistant/provider");
    await ask(model(() => { throw new Away("away", { read: 0, written: 0, kept: 100_000, again: 0 }); }), "late?");
    expect(Number((await db.assistantSpend.findFirstOrThrow()).cost)).toBeCloseTo(0.25);
  });

  it("a stop of a machine recorded since makes the figures of before old", async () => {
    const { talk } = await ask(model(text("Nothing.")), "late?");
    await ask(model(text("Nothing.")), "late?", talk);
    expect(asked.at(-1)!.at(-1)!.content).not.toMatch(/records changed/);
    const stop = await db.machineDowntime.create({ data: { date: new Date("2026-12-26"), customName: "A machine", customDept: "Cut", customCentre: "Cutting", hours: 1 } });
    await ask(model(text("Nothing.")), "late?", talk);
    expect(asked.at(-1)!.at(-1)!.content).toMatch(/records changed/);
    await db.machineDowntime.delete({ where: { id: stop.id } });
  });

  it("no name goes out in a refusal or in the meaning of a word, a machine is found, and a day without papers is said as that day", async () => {
    const { carriedOut, deskOf } = await import("@/lib/server/assistant/tools"), { Ledger } = await import("@/lib/domain/assistant/ledger");
    const beda = await db.user.create({ data: { email: `beda-${Date.now()}@x.co`, name: "Beda", passwordHash: "x:y" } });
    const machine = await db.machine.create({ data: { name: `Trial Press ${Date.now()}` } });
    try {
      const d = await deskOf(new Ledger(), new Date(), owner);
      const no = await carriedOut(d, "ask_rows", { set: "orders", where: [{ column: "remaining", op: "more_than", values: [ORDER] }] });
      expect(no.refused).toBe(true);
      expect(no.said).not.toContain("40999");
      for (const words of ["order", "paper", "late", "delay", "target", "weekly", "usual day", "production report"]) expect((await carriedOut(d, "explain", { words })).said).not.toMatch(/beda/i);
      // each number of a rule is a figure, so that it can be said in Arabic
      expect((await carriedOut(d, "explain", { words: "usual day of a machine" })).said).toMatch(/last a\d+=10 worked days/);
      expect((await carriedOut(d, "explain", { words: "shift hours" })).said).toMatch(/Factory settings/);
      expect((await carriedOut(d, "find", { words: "trial press" })).said).toMatch(/\(machine\)/);
      const day = await carriedOut(d, "ask_rows", { set: "papers", day: "2026-12-25", measures: [{ how: "count" }] });
      expect(day.said).toMatch(/No papers are recorded for a\d+=2026-12-25/);
    } finally {
      await db.machine.delete({ where: { id: machine.id } });
      await db.user.delete({ where: { id: beda.id } });
    }
  });

  it("a talk is its person's alone, and old ones go unless pinned", async () => {
    const { talk, id } = await ask(model(text("Nothing.")), "late?");
    expect(await T.talkOf(other, talk)).toBeNull();
    expect(await T.askOf(other, id)).toBeNull();
    await expect(T.changeTalk(other, { id: talk, remove: true })).rejects.toThrow(/not there/);
    await T.changeTalk(owner, { id: talk, pinned: true });
    await db.assistantTalk.updateMany({ data: { lastAt: new Date(Date.now() - 40 * 86_400_000) } });
    await ask(model(text("Nothing.")), "late?");
    expect(await T.talksOf(owner)).toHaveLength(2);
    await T.changeTalk(owner, { id: talk, title: "Mine" });
    await db.$executeRaw`UPDATE "AssistantTalk" SET "pinned" = false WHERE "id" = ${talk}`;
    expect((await T.talksOf(owner, "mine"))[0]).toMatchObject({ title: "Mine" });
    await ask(model(text("Nothing.")), "late?");
    expect(await T.talkOf(owner, talk)).toBeNull();
  });
});
