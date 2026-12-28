import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's changes to the app's data (ADR 0061, #520), against the screens' own functions stubbed: a card is
// prepared by the screen's review and checks (what the person did not name filled as the screen would, a refusal
// handed back for the model to fix or ask), and, approved, saved by the screen's own write on what the card showed,
// as the person; a card made on data that moved since is out of date.

const h = vi.hoisted(() => ({
  stamp: 100 as number | null,
  keys: new Set<string>(["report.record", "planLibrary.edit", "plans.import", "lv.plans"]),
  ahead: [] as string[][],
  flags: null as null | { log: unknown[]; att: unknown[] },
  recorded: [] as unknown[],
  was: [] as unknown[], extraWas: [] as unknown[][], attWas: null as unknown[][] | null, fileWas: false,
  logReview: null as unknown,
  logSaved: [] as unknown[],
  logRow: null as unknown[] | null,
  attRow: null as unknown[] | null,
  mapLine: null as unknown,
  mapReview: { at: 100, moved: [] } as unknown,
  mapSaved: [] as unknown[],
  libRow: null as null | { version: string; cells: string[] },
  libSaved: [] as unknown[],
  photo: null as null | { id: number; name: string; size: number; sha256: string; type: string; kind: string; data: Uint8Array },
  photoAsked: [] as unknown[],
  flagFiles: [] as unknown[],
  stored: [] as unknown[],
  stages: [] as unknown[],
  checks: [] as unknown[],
  warn: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/auth", () => ({ hiddenTabsOf: () => new Set(), hasPerm: (_u: unknown, k: string) => h.keys.has(k), getCurrentUser: async () => null }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/server/tracking", () => ({
  inputsStamp: async () => h.stamp,
  extraRowFlags: async (extra: unknown[]) => extra.map(() => null), extraRecorded: async () => h.extraWas, paperRecorded: async () => h.fileWas,
  recordedRows: async () => h.was, engineTracker: async () => null, paperMachines: async () => [],
  logRowCells: async () => h.logRow,
  attRowCells: async () => h.attRow,
  trackingInputs: async () => (h.attWas ? { att: h.attWas } : null),
  logView: async () => null,
  // a new day's first rows move something only when it is told they are new rows (#1433)
  reviewInputsChange: async (_key: string, _change: unknown, added = 0) => ({ at: h.stamp, moved: [{ mo: "PF01/MO/49333", line: "TR", was: { done: 2, status: "" }, now: { done: 3, status: "" } }], stages: added ? h.stages : [], checks: h.checks }),
  reviewLogChange: async () => h.logReview,
  saveLogChange: async (...a: unknown[]) => { h.logSaved.push(a); return a[1] === h.stamp ? { rows: 1 } : { stale: true }; },
}));
vi.mock("@/lib/server/paperIntake", () => ({
  checkPaperRows: async (log: unknown[]) => ({ ahead: h.ahead.length ? h.ahead : log.map(() => []), stages: null }),
  paperRowFlags: async (_l: unknown, _a: unknown, files: unknown) => { h.flagFiles.push(files); return h.flags; },
  paperRowWarnings: async (log: unknown[]) => log.map(() => h.warn),
  paperSourceOf: (files: { name: string }[], i: number, source = "") => (i < 0 ? source : files[i]?.name || "an uploaded file"),
  recordPaperRows: async (rows: unknown, by: { name: string }, how: unknown) => { h.recorded.push({ rows, by: by.name, how }); return { log: 1, att: 0, recording: 9, replaced: 0 }; },
}));
vi.mock("@/lib/server/ai/apiFiles", () => ({ keptFile: async (...a: unknown[]) => { h.photoAsked.push(a); return h.photo; }, apiFileExt: (kind: string, type: string) => (kind === "pdf" ? ".pdf" : kind === "excel" ? ".xlsx" : `.${type.split("/")[1]}`) }));
vi.mock("@/lib/server/uploads", () => ({ storePaper: async (...a: unknown[]) => { h.stored.push(a); return "/uploads/papers/x.png"; } }));
vi.mock("@/lib/server/partsMap", () => ({
  NOT_LOADED: "not loaded",
  MAX_MAP_CHANGES: 400,
  mapLineOf: async () => h.mapLine,
  reviewMapChanges: async () => h.mapReview,
  saveMapChanges: async (...a: unknown[]) => { h.mapSaved.push(a); return { ok: true }; },
  partsMapView: async () => null,
  reviewMapChange: async () => h.mapReview,
  saveMapChange: async (...a: unknown[]) => { h.mapSaved.push(a); return { ok: true }; },
}));
vi.mock("@/lib/server/planLibrary", () => ({
  libraryRowOf: async () => h.libRow,
  libraryView: async () => null,
  reviewLibraryChange: async (c: { cells: string[] | null }) => ({ changes: c.cells ? [{ header: "Units a day", from: "30", to: c.cells[1] }] : [{ header: "Plan line", from: "TX", to: "" }] }),
  saveLibraryChange: async (c: unknown) => { h.libSaved.push(c); return { saved: "Saved in Targets." }; },
}));

import { AI_ACTIONS } from "@/lib/server/ai/tools";
import { chatDrafts } from "@/lib/server/ai/tools/recordActions";
import type { ActionDef, Proposal, ToolCtx } from "@/lib/server/ai/tools/types";
import { toolAllowed } from "@/lib/server/ai/tools/types";
import type { User } from "@prisma/client";

const beda = { id: 1, name: "Beda", isOwner: true } as User;
// 08:00 UTC = 11:00 Riyadh: the Day shift of 12-12 is running
const ctx: ToolCtx = { user: beda, hidden: new Set(), now: new Date("2026-12-12T08:00:00Z"), todayISO: "2026-12-12" };
const action = (n: string) => AI_ACTIONS.get(n) as ActionDef<Record<string, unknown>>;

beforeEach(() => {
  h.stamp = 100;
  h.ahead = [];
  h.flags = null;
  h.recorded = [];
  h.logSaved = [];
  h.mapSaved = [];
  h.libSaved = [];
  h.photo = null;
  h.photoAsked = [];
  h.flagFiles = [];
  h.stored = [];
  h.stages = [];
  h.checks = [];
  h.warn = [];
  h.keys = new Set(["report.record", "planLibrary.edit", "plans.import", "lv.plans"]);
});

describe("rows typed in the chat", () => {
  it("take the shift running now when the person named none; a shift named alone is its last one begun", () => {
    const d = chatDrafts({ production: [{ stage: "Cutting", qty: 40 }, { stage: "Welding", qty: 6, shift: "Night" }], attendance: [{ dept: "Painting", present: 12, date: "2026-12-10", shift: "Day" }] }, ctx.now, false);
    expect(d.log.map((r) => [r.date, r.shift])).toEqual([["2026-12-12", "Day"], ["2026-12-11", "Night"]]);
    expect(d.att[0]).toMatchObject({ date: "2026-12-10", shift: "Day", dept: "Painting", present: 12, sure: true, file: -1 });
    // 02:00 Riyadh: last night's shift is still running
    expect(chatDrafts({ production: [{ stage: "Cutting", qty: 1 }] }, new Date("2026-12-11T23:00:00Z"), false).log[0]).toMatchObject({ date: "2026-12-11", shift: "Night" });
  });
});

describe("ADR 0061: propose_record_papers", () => {
  const rec = action("propose_record_papers");
  const input = { production: [{ stage: "Cutting", machine: "BOD1", part: "Side plate", qty: 40, parts_no: "12", mo: "PF01/MO/49333" }] };

  it("makes a card of the rows and the MOs that move, on the rows as checked — and records nothing", async () => {
    const p = (await rec.prepare(input, ctx)) as Proposal;
    expect(p.title).toBe("Record 1 production row");
    expect(p.changes[0].label).toBe("Production 1");
    expect(p.changes[0].after).toContain("BOD1");
    expect(p.changes.at(-1)).toMatchObject({ label: "MO PF01/MO/49333", before: "2 done", after: "3 done" });
    expect(p.snapshot).toMatchObject({ at: 100, log: [{ date: "2026-12-12", shift: "Day", machine: "BOD1", qty: 40, partsNo: "12" }] });
    expect(h.recorded).toEqual([]);
  });
  it("brief 03: shows each stage's sets before and after, the engine's verdict and what needs a look", async () => {
    h.stages = [{ mo: "PF01/MO/49333", line: "TX", component: "Tank", stage: "Cutting", plan: 30, was: 15, now: 25, left: 5,
      parts: [{ no: 2, name: "", was: 15, now: 25, needed: 30, left: 5, excess: 0, next: 1 }] }];
    h.checks = [{ check: "✓", line: "TX", placed: "PF01/MO/49333 +10", placements: [], byUnits: true }];
    h.warn = ["machine not in the list"];
    const p = (await rec.prepare(input, ctx)) as Proposal;
    expect(p.changes[0].after).toContain("placed: PF01/MO/49333 +10");
    expect(p.changes[0].after).toContain("check: machine not in the list");
    expect(p.changes.find((c) => c.label === "MO PF01/MO/49333 · Tank · Cutting")).toMatchObject({ before: "15 of 30 sets", after: "25 of 30 sets, 5 left · #2 15 → 25 of 30 pcs, next set short 1" });
    expect(p.snapshot).toMatchObject({ sets: ["PF01/MO/49333|Tank|Cutting|25"] });
  });
  it("brief 03: approved after other records moved its balances, the card is stale and records nothing", async () => {
    h.stages = [{ mo: "M", line: "TX", component: "Tank", stage: "Cutting", plan: 30, was: 15, now: 25, left: 5, parts: [] }];
    const p = (await rec.prepare(input, ctx)) as Proposal;
    expect(await rec.recheck!(input, p.snapshot)).toBeNull(); // nothing came in since
    h.stamp = 101;
    expect(await rec.recheck!(input, p.snapshot)).toBeNull(); // something came in, the same sets
    h.stages = [{ ...(h.stages[0] as object), now: 24 }];
    expect(await rec.recheck!(input, p.snapshot)).toContain("balances it showed changed");
  });
  it("types each row as every recording path does: text trimmed, the reason capped", async () => {
    const d = chatDrafts({ production: [{ stage: " Welding ", qty: 2, ahead_reason: "x".repeat(400) }] }, ctx.now, false);
    expect(d.log[0].stage).toBe("Welding");
    expect(d.log[0].ahead).toHaveLength(200);
  });
  it("keeps a yes to record anyway only on a row flagged when the card was made", async () => {
    const two = { production: [{ ...input.production[0], record_anyway: true }, { ...input.production[0], parts_no: "13", record_anyway: true }] };
    h.flags = { log: [{ why: ["already recorded"], again: true, replaces: false }, null], att: [] };
    const p = (await rec.prepare(two, ctx)) as Proposal;
    expect((p.snapshot.log as { anyway?: boolean }[]).map((r) => !!r.anyway)).toEqual([true, false]);
  });
  it("records a row ahead of the stage before with no reason, marked on the card (ADR 0090)", async () => {
    h.ahead = [["Welding ahead of Cutting"]];
    const p = (await rec.prepare(input, ctx)) as Proposal;
    expect(p.changes.find((c) => c.label === "Production 1")?.after).toMatch(/ahead: Welding ahead of Cutting, the later stage closes the earlier one/);
    h.ahead = [["Welding ahead of Cutting"]];
    expect(typeof (await rec.prepare({ production: [{ ...input.production[0], ahead_reason: "cut on the old paper" }] }, ctx))).toBe("object");
  });
  it("asks before recording a row flagged as already recorded, and takes the person's yes", async () => {
    h.flags = { log: [{ why: ["already recorded"], again: true, replaces: false }], att: [] };
    expect(await rec.prepare(input, ctx)).toMatch(/record_anyway/);
    const p = (await rec.prepare({ production: [{ ...input.production[0], record_anyway: true }] }, ctx)) as Proposal;
    expect(p.changes[0].after).toContain("recorded anyway");
  });
  it("for the assistant, holds back what is recorded already, also from another paper, and records the rest (#1419)", async () => {
    const mine = { ...ctx, papersBeside: [] }, row = input.production[0], three = { production: [row, { ...row, parts_no: "13" }, { ...row, parts_no: "14", qty: 7 }] };
    // the same day, machine, part and quantity, written without its order on another paper
    const rec1 = (partsNo: string, source: string) => ({ day: "2026-12-12", shift: "Day", stage: "Cutting", machine: "BOD1", part: row.part, partsNo, qty: 40, mo: "", bom: "", fg: "", note: "", source, voided: null });
    h.was = [rec1("12", "a.jpg"), rec1("13", "final report.jpg")];
    h.flags = { log: [{ why: ["already recorded"], again: true, replaces: false }, null, null], att: [] };
    const p = (await rec.prepare(three, mine)) as Proposal, snap = p.snapshot as { log: { partsNo: string }[]; held: { production: (string | null)[] } };
    expect(snap.log.map((r) => r.partsNo)).toEqual(["14"]);
    expect(snap.held.production).toEqual([expect.stringMatching(/^Recorded already: a\.jpg/), expect.stringContaining("final report.jpg"), null]);
    expect(p.changes.map((c) => c.label)).toEqual(expect.arrayContaining(["Production 3", "Production 1", "Production 2"]));
    // the person says it is another work
    h.flags = { log: [null, null, null], att: [] };
    const all = (await rec.prepare({ production: three.production.map((r) => ({ ...r, record_anyway: true })) }, mine)) as Proposal;
    expect((all.snapshot as { log: unknown[] }).log).toHaveLength(3);
    // the API's own card is as it was: it asks what the recording asks, and holds nothing back
    const api = (await rec.prepare(three, ctx)) as Proposal;
    expect((api.snapshot as { log: unknown[] }).log).toHaveLength(3);
    expect(JSON.stringify(api.changes)).not.toMatch(/final report|Recorded already/);
    h.was = [];
  });
  it("for the assistant, another quantity, crew or line twice is marked and recorded by the press, never called recorded (#1419)", async () => {
    const mine = { ...ctx, papersBeside: [] }, row = input.production[0], why = (w: string, more = {}) => ({ why: [w], again: true, replaces: false, ...more });
    type Snap = { log: { anyway?: boolean }[]; att: { anyway?: boolean; replace?: boolean }[]; held: Record<string, (string | null)[]>; said: Record<string, string[][]> };
    h.flags = { log: [why("possible re-read: 30 already recorded on this line"), null], att: [why("possible repeat: B4-09 already recorded for this shift, 2 present"), { why: ["already typed on Shifts: 9 present, recording this paper's replaces it"], again: false, replaces: true }, why("possible repeat: the same figures", { same: true })] };
    const at = { day: "2026-12-12", shift: "Day", dept: "Welding TX", present: 12 };
    const s = ((await rec.prepare({ production: [row, { ...row, parts_no: "13" }], attendance: [at, at, at] }, mine)) as Proposal).snapshot as unknown as Snap;
    expect(s.held).toMatchObject({ production: [null, null], attendance: [null, null, expect.stringMatching(/^Recorded already/)] });
    expect(s.said.production).toMatchObject([[expect.stringMatching(/^Possible re-read: 30/)], []]);
    expect(s.said.attendance).toMatchObject([[expect.stringMatching(/2 present/)], [expect.stringMatching(/replaces it/)], []]);
    expect([s.log.map((r) => !!r.anyway), s.att.map((r) => [!!r.anyway, !!r.replace])]).toEqual([[true, false], [[true, false], [true, true]]]);
  });
  it("holds a row back for a paper beside it, and for what is recorded, on a third paper too (#1419)", async () => {
    const row = input.production[0], draft = chatDrafts({ production: [row] }, ctx.now, false).log[0], beside = (more: object) => ({ ...ctx, papersBeside: [{ id: 5, name: "a.jpg", log: [], att: [], extra: [], ...more }] });
    h.flags = null;
    const by = async (c: object) => ((await rec.prepare({ production: [row] }, c as ToolCtx)) as Proposal).snapshot as unknown as { by: { production: unknown[] }; held: { production: unknown[] } };
    expect(await by(beside({ log: [draft] }))).toMatchObject({ by: { production: [{ cards: [5] }] }, held: { production: [expect.stringMatching(/a\.jpg beside it/)] } });
    const was = [{ day: draft.date, shift: draft.shift, stage: draft.stage, machine: draft.machine, part: draft.part, partsNo: draft.partsNo, qty: draft.qty, mo: draft.mo, bom: "", fg: "", note: "", source: "r.jpg", voided: null }];
    h.was = was;
    expect(await by(beside({}))).toMatchObject({ by: { production: [null] }, held: { production: [expect.stringMatching(/r\.jpg/)] } });
    // put back by the person: their yes stands also where the other paper only waits
    h.was = [];
    expect(((await rec.prepare({ production: [{ ...row, record_anyway: true }] }, beside({ log: [draft] }) as ToolCtx)) as Proposal).snapshot).toMatchObject({ held: { production: [null] }, log: [{ anyway: true }] });
    // the paper after it recorded the same row as another work: that one says nothing against this row
    h.was = was;
    expect(await by({ ...beside({}), papersApart: { log: [draft], att: [], extra: [] } })).toMatchObject({ held: { production: [null] } });
    h.was = [...was, ...was];
    expect(await by({ ...beside({}), papersApart: { log: [draft], att: [], extra: [] } })).toMatchObject({ held: { production: [expect.any(String)] } });
    // one figure of two papers says so: those are recorded first
    h.was = [];
    const lines = [{ ...draft, qty: 1 }, { ...draft, qty: draft.qty! - 1 }], two = lines.map((l, i) => ({ id: 5 + i, name: `${i}.jpg`, log: [l], att: [], extra: [] }));
    expect(await by({ ...ctx, papersBeside: two })).toMatchObject({ by: { production: [{ cards: [5, 6], total: true }] } });
  });
  it("extra work: one recorded line answers for one row of a paper, and a file recorded before marks its new rows (#1419)", async () => {
    const e = { line: "TR", stage: "Cutting", item: "Plate", qty: 5, kind: "Recut", date: "2026-12-12", shift: "Day" }, d = chatDrafts({ extra: [e] } as never, ctx.now, false).extra[0], held = (await import("@/lib/tracking/extraWork")).extraCells(d, "");
    const run = async (near: object[]) => ((await rec.prepare({ extra: [e] } as never, { ...ctx, papersBeside: near } as ToolCtx)) as Proposal).snapshot as unknown as { held: { extra: unknown[] }; said: { extra: string[][] } };
    h.flags = null; h.extraWas = [held];
    expect((await run([])).held.extra).toEqual([expect.stringMatching(/^Recorded already/)]);
    expect((((await rec.prepare({ extra: [e, e] } as never, { ...ctx, papersBeside: [] } as ToolCtx)) as Proposal).snapshot as { held: { extra: unknown[] } }).held.extra).toEqual([expect.any(String), null]);
    h.extraWas = []; h.fileWas = true;
    expect(await run([])).toMatchObject({ held: { extra: [null] }, said: { extra: [["This paper was recorded before"]] } });
    h.fileWas = false;
  });
  it("a crew said to be another one lifts the hold of one recorded row alone (#1419)", async () => {
    const e = { date: "2026-12-12", shift: "Day", dept: "Welding TX", present: 12 }, d = chatDrafts({ attendance: [e] } as never, ctx.now, false).att[0], cells = (await import("@/lib/tracking/intake")).attCells(d, "");
    h.flags = { log: [], att: [{ why: ["the same people"], again: true, replaces: false, same: true }] };
    const held = async (rows: unknown[][]) => { h.attWas = rows; return (((await rec.prepare({ attendance: [e] } as never, { ...ctx, papersBeside: [], papersApart: { log: [], att: [d], extra: [] } } as ToolCtx)) as Proposal).snapshot as { held: { attendance: unknown[] } }).held.attendance; };
    expect([await held([cells]), await held([cells, cells])]).toEqual([[null], [expect.any(String)]]);
    h.flags = null; h.attWas = null;
  });
  it("half a yes to a typed attendance figure still says that it is replaced (#1419)", async () => {
    h.flags = { log: [], att: [{ why: ["already typed on Shifts: 9 present, recording this paper's replaces it", "possible repeat: x"], again: true, replaces: true }] };
    const s = ((await rec.prepare({ attendance: [{ day: "2026-12-12", shift: "Day", dept: "Welding TX", present: 12, record_anyway: true }] } as never, { ...ctx, papersBeside: [] })) as Proposal).snapshot as unknown as { said: { attendance: string[][] } };
    expect(s.said.attendance[0].join()).toMatch(/replaces it/);
    h.flags = null;
  });
  it("attendance: each question asks for its own tick, and the card says which happens (ADR 0133)", async () => {
    const row = { day: "2026-12-12", shift: "Day", dept: "Welding TX", present: 12 }, yes = (t: object) => rec.prepare({ attendance: [{ ...row, ...t }] }, ctx);
    const again = { why: ["possible repeat: B4-09 already recorded for this shift, 2 present"], again: true, replaces: false };
    h.flags = { log: [], att: [again] };
    expect(await yes({ replace: true })).toMatch(/B4-09 already recorded.*\(record_anyway\)/);
    expect(((await yes({ record_anyway: true })) as Proposal).changes[0].after).toMatch(/recorded anyway/);
    h.flags = { log: [], att: [{ why: ["already typed on Shifts: 9 present"], again: false, replaces: true }] };
    expect(await yes({ record_anyway: true })).toMatch(/\(replace\)/);
    const p = (await yes({ replace: true, record_anyway: true })) as Proposal;
    expect(p.changes[0].after).toMatch(/replaces the figure typed on Records/);
    expect(p.changes[0].after).not.toMatch(/recorded anyway/);
    expect(p.snapshot.att).toMatchObject([{ replace: true }]);
    expect((p.snapshot.att as object[])[0]).not.toHaveProperty("anyway"); // a yes to a question nobody asked is dropped
    h.flags = { log: [], att: [{ why: ["a", "b"], again: true, replaces: true }] };
    expect(await yes({})).toMatch(/\(replace and record_anyway\)/);
  });
  it("approved, records the rows the card showed through the one recording path, as the person", async () => {
    const p = (await rec.prepare(input, ctx)) as Proposal;
    const said = await rec.execute(input, beda, p.snapshot);
    expect(h.recorded).toEqual([{ rows: { log: p.snapshot.log, att: [], extra: [], files: [] }, by: "Beda", how: { source: "the API" } }]);
    expect(said).toContain("recording 9");
  });
  it("keeps the photo of the paper as Read papers keeps one, and records it as the rows' paper", async () => {
    h.photo = { id: 7, name: "chat-abc.png", size: 900, sha256: "a".repeat(64), type: "image/png", kind: "image", data: new Uint8Array([1, 2, 3]) };
    const withPhoto = { ...input, photo_file_id: 7 };
    const paper = { sha256: "a".repeat(64), name: "chat-abc.png", size: 900 };
    const p = (await rec.prepare(withPhoto, ctx)) as Proposal;
    // only a photo of this person's chat, flagged by its hash like a paper read twice
    expect(h.photoAsked).toEqual([[1, 7, ["image", "excel", "pdf"], { bytes: true }]]);
    expect(h.flagFiles).toEqual([[paper]]);
    expect(h.stored).toEqual([["a".repeat(64), ".png", Buffer.from([1, 2, 3])]]);
    expect(p.snapshot).toMatchObject({ files: [paper], log: [{ file: 0 }] });
    expect(p.changes.at(-1)).toMatchObject({ label: "Paper", after: expect.stringContaining("chat-abc.png") });
    await rec.execute(withPhoto, beda, p.snapshot);
    expect((h.recorded[0] as { rows: { files: unknown[] } }).rows.files).toEqual([paper]);
  });
  it("refuses a file # that is not a paper this account sent", async () => {
    expect(await rec.prepare({ ...input, photo_file_id: 8 }, ctx)).toMatch(/not a paper this account sent/);
    expect(h.stored).toEqual([]);
  });
});

describe("propose_log_change", () => {
  const log = action("propose_log_change");
  const cells = [46368, "Day", "Cutting", "BOD1", "", "Side plate", 40, "", "12", "PF01/MO/49333", ""];

  it("fixes only the fields named, from the row as recorded", async () => {
    h.logRow = cells;
    h.logReview = { at: 100, rows: 1, moved: [], flags: [], lines: [{ id: 5, before: "40 × Side plate", after: "30 × Side plate" }] };
    const p = (await log.prepare({ kind: "fix", row_ids: [5], set: { qty: 30 } }, ctx)) as Proposal;
    expect(p.snapshot.change).toMatchObject({ kind: "fix", id: 5, fix: { day: "2026-12-12", shift: "Day", stage: "Cutting", machine: "BOD1", part: "Side plate", qty: 30, mo: "PF01/MO/49333" } });
    expect(p.changes[0]).toEqual({ label: "Row 5", before: "40 × Side plate", after: "30 × Side plate" });
  });
  it("voids only with the person's reason", async () => {
    expect(await log.prepare({ kind: "void", row_ids: [5] }, ctx)).toMatch(/reason/);
  });
  it.each(["Laser Cutting TX", "Bending LV/MB", "Punching LV/MB"])("%s: an attendance fix that now looks recorded already asks its tick and the reviewed paper's reason together (ADR 0133)", async (dept) => {
    h.logRow = null;
    h.attRow = [46368, "Day", dept, 3, "", "", "", 2, "", "B4-09 crew one"];
    h.logReview = { at: 100, rows: 1, moved: [], reviewed: true, flags: [{ id: 5, what: `Attendance ${dept}`, why: ["possible repeat"] }], lines: [{ id: 5, before: "3", after: "2" }] };
    const fix = (t: object) => log.prepare({ kind: "fix", row_ids: [5], set: { present: 2 }, ...t }, ctx);
    expect(await fix({})).toMatch(/possible repeat.*record_anyway_ids\. Its paper was reviewed/);
    expect(await fix({ record_anyway_ids: [5] })).toMatch(/^Its paper was reviewed/);
    const p = (await fix({ record_anyway_ids: [5], reason: "misread" })) as Proposal;
    expect(p.snapshot.change).toMatchObject({ kind: "att", id: 5, fix: { present: 2, note: "B4-09 crew one" }, anyway: [5] });
    expect(p.changes[0].after).toBe("2 (counted anyway)");
  });
  it("is out of date once anything was recorded since, and saves on the review's moment", async () => {
    h.logReview = { at: 100, rows: 2, moved: [], flags: [], lines: [] };
    const input = { kind: "void", row_ids: [5, 6], reason: "read twice" };
    const p = (await log.prepare(input, ctx)) as Proposal;
    expect(p.risk).toBe("high");
    expect(await log.recheck!(input, p.snapshot)).toBeNull();
    await log.execute(input, beda, p.snapshot);
    expect(h.logSaved[0]).toEqual([{ kind: "void", ids: [5, 6], reason: "read twice" }, 100, { id: 1, name: "Beda" }, "read twice", expect.any(Set)]);
    h.stamp = 101;
    expect(await log.recheck!(input, p.snapshot)).toMatch(/since/);
  });
});

describe("propose_parts_map_change", () => {
  const map = action("propose_parts_map_change");
  const line = { line: "TR", model: "14002E13M13", fields: { component: "Tank", partNo: 3, name: "Side", pcs: 2, key: true, bent: false, libNames: [] }, voided: false };

  it("edits only the fields named, on the line's own map", async () => {
    h.mapLine = line;
    const p = (await map.prepare({ kind: "edit", line: "TR", line_id: 9, set: { pcs: 4 } }, ctx)) as Proposal;
    expect(p.snapshot.change).toEqual({ kind: "edit", line: "TR", id: 9, fields: { ...line.fields, pcs: 4 } });
    expect(p.changes[0]).toMatchObject({ label: "Line 9", before: expect.stringContaining("× 2"), after: expect.stringContaining("× 4") });
    expect(await map.prepare({ kind: "edit", line: "LV", line_id: 9, set: { pcs: 4 } }, ctx)).toMatch(/TR map/);
  });
  it("is refused on a line whose maps the person may not change", async () => {
    h.mapLine = line;
    h.keys.delete("plans.import");
    // the key is held per line: LV still open, TR closed, before any card is prepared
    expect(toolAllowed(map, ctx.user, { kind: "edit", line: "TR", line_id: 9 })).toBe(false);
    expect(toolAllowed(map, ctx.user, { kind: "edit", line: "LV", line_id: 9 })).toBe(true);
  });
  it("approved, saves the change the card showed", async () => {
    h.mapLine = line;
    const input = { kind: "void", line: "TR", line_id: 9, reason: "not on this BoM" };
    const p = (await map.prepare(input, ctx)) as Proposal;
    await map.execute(input, beda, p.snapshot);
    expect(h.mapSaved[0]).toEqual([{ kind: "void", line: "TR", id: 9 }, 100, { id: 1, name: "Beda" }, "not on this BoM"]);
  });
});

describe("propose_library_change", () => {
  const lib = action("propose_library_change");
  const row = ["TX", "", "", "", "30", "", "", ""];

  it("changes only the columns named, on the row as read, and is out of date once the row changed", async () => {
    h.libRow = { version: "v1", cells: row };
    const input = { table: "targets", key: "7", set: [{ column: "Target a day", value: "35" }, { column: "From (blank = always)", value: "20-12-2026" }] };
    const p = (await lib.prepare(input, ctx)) as Proposal;
    const change = p.snapshot.change as { cells: string[]; version: string };
    expect(change.version).toBe("v1");
    expect(change.cells).toEqual(["TX", "", "", "", "35", "20-12-2026", "", ""]); // read into a day when saved
    expect(await lib.recheck!(input, p.snapshot)).toBeNull();
    await lib.execute(input, beda, p.snapshot);
    expect(h.libSaved).toEqual([change]);
    h.libRow = { version: "v2", cells: row };
    expect(await lib.recheck!(input, p.snapshot)).toMatch(/changed/);
  });
  it("names the columns when one is not the table's", async () => {
    h.libRow = { version: "v1", cells: row };
    expect(await lib.prepare({ table: "targets", key: "7", set: [{ column: "colour", value: "red" }] }, ctx)).toMatch(/not a column of Targets: Plan line/);
  });
  it("deletes a row named by its key", async () => {
    h.libRow = { version: "v1", cells: row };
    const p = (await lib.prepare({ table: "targets", key: "7", delete: true }, ctx)) as Proposal;
    expect(p).toMatchObject({ title: "Delete 7 in Targets", risk: "high", snapshot: { change: { cells: null, version: "v1" } } });
  });
});

