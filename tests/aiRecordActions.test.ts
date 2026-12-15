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
  logReview: null as unknown,
  logSaved: [] as unknown[],
  logRow: null as unknown[] | null,
  mapLine: null as unknown,
  mapReview: { at: 100, moved: [] } as unknown,
  mapSaved: [] as unknown[],
  libRow: null as null | { version: string; cells: string[] },
  libSaved: [] as unknown[],
  partsSig: "s1",
  partsSaved: [] as unknown[],
  photo: null as null | { id: number; name: string; size: number; sha256: string; type: string; kind: string; data: Uint8Array },
  photoAsked: [] as unknown[],
  flagFiles: [] as unknown[],
  stored: [] as unknown[],
  waiting: "" as unknown,
  closed: null as string | null,
  linked: [] as unknown[],
  stages: [] as unknown[],
  checks: [] as unknown[],
  warn: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/auth", () => ({ hiddenTabsOf: () => new Set(), hasPerm: (_u: unknown, k: string) => h.keys.has(k), getCurrentUser: async () => null }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/server/tracking", () => ({
  inputsStamp: async () => h.stamp,
  extraRowFlags: async (extra: unknown[]) => extra.map(() => null),
  logRowCells: async () => h.logRow,
  trackingInputs: async () => null,
  logView: async () => null,
  reviewInputsChange: async () => ({ at: h.stamp, moved: [{ mo: "PF01/MO/49333", line: "TR", was: { done: 2, status: "" }, now: { done: 3, status: "" } }], stages: h.stages, checks: h.checks }),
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
vi.mock("@/lib/server/waitingPapers", () => ({
  openWaitingPaper: async () => h.waiting,
  waitingPaperClosed: async () => h.closed,
  linkWaitingRecording: async (...a: unknown[]) => { h.linked.push(a); },
}));
vi.mock("@/lib/server/uploads", () => ({ storePaper: async (...a: unknown[]) => { h.stored.push(a); return "/uploads/papers/x.png"; } }));
vi.mock("@/lib/server/partsMap", () => ({
  NOT_LOADED: "not loaded",
  mapLineOf: async () => h.mapLine,
  partsMapGaps: async () => null,
  partsMapView: async () => null,
  reviewPartsMap: async () => ({ error: "x" }),
  savePartsMap: async () => ({ error: "x" }),
  reviewMapChange: async () => h.mapReview,
  saveMapChange: async (...a: unknown[]) => { h.mapSaved.push(a); return { ok: true }; },
}));
vi.mock("@/lib/server/planLibrary", () => ({
  libraryRowOf: async () => h.libRow,
  libraryView: async () => null,
  reviewLibraryChange: async (c: { cells: string[] | null }) => ({ changes: c.cells ? [{ header: "qty_per_unit", from: "1", to: c.cells[13] }] : [{ header: "part_id", from: "P1", to: "" }], warnings: [] }),
  saveLibraryChange: async (c: unknown) => { h.libSaved.push(c); return { saved: "Saved in Cut parts." }; },
  reviewLibraryParts: async (i: { model: string; rows: string[][] }) => ({
    model: i.model, rows: i.rows.map((r, n) => [r[0] || `${i.model}-${r[2]}-00${n + 1}`, i.model, ...r.slice(2)]), had: 3, warnings: ["w"], sig: h.partsSig,
  }),
  saveLibraryParts: async (...a: unknown[]) => { h.partsSaved.push(a); return { saved: "2 cut parts of B added in the Planning library." }; },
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
  h.partsSig = "s1";
  h.partsSaved = [];
  h.photo = null;
  h.photoAsked = [];
  h.flagFiles = [];
  h.stored = [];
  h.waiting = "There is no waiting paper #5.";
  h.closed = null;
  h.linked = [];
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
    h.flags = { log: [{ why: ["already recorded"], hard: false, replaces: false }, null], att: [] };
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
    h.flags = { log: [{ why: ["already recorded"], hard: false, replaces: false }], att: [] };
    expect(await rec.prepare(input, ctx)).toMatch(/record_anyway/);
    const p = (await rec.prepare({ production: [{ ...input.production[0], record_anyway: true }] }, ctx)) as Proposal;
    expect(p.changes[0].after).toContain("recorded anyway");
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
  it("ADR 0079: takes a waiting WhatsApp paper as the rows' paper and links the recording to it once approved", async () => {
    expect(await rec.prepare({ ...input, waiting_paper_id: 5 }, ctx)).toBe("There is no waiting paper #5.");
    expect(rec.parse!({ ...input, waiting_paper_id: 5, photo_file_id: 7 })).toMatch(/not both/);
    h.waiting = { sha256: "b".repeat(64), ext: ".jpg", name: "whatsapp-5.jpg", size: 4, bytes: Buffer.from([1, 2, 3, 4]) };
    const withPaper = { ...input, waiting_paper_id: 5 };
    const paper = { sha256: "b".repeat(64), name: "whatsapp-5.jpg", size: 4 };
    const p = (await rec.prepare(withPaper, ctx)) as Proposal;
    expect(h.photoAsked).toEqual([]);
    expect(h.stored).toEqual([["b".repeat(64), ".jpg", Buffer.from([1, 2, 3, 4])]]);
    expect(p.snapshot).toMatchObject({ files: [paper], log: [{ file: 0 }], waitingPaperId: 5 });
    expect(p.summary).toContain("WhatsApp paper #5");
    expect(h.linked).toEqual([]);
    await rec.execute(withPaper, beda, p.snapshot);
    expect((h.recorded[0] as { rows: { files: unknown[] } }).rows.files).toEqual([paper]);
    expect(h.linked).toEqual([[5, 9]]);
    // marked not a paper (or recorded) since the card was made: nothing is recorded
    h.closed = "Waiting paper #5 is not-a-paper: only a waiting paper or one with a question takes a card.";
    await expect(rec.execute(withPaper, beda, p.snapshot)).rejects.toThrow(/not-a-paper/);
    expect(h.recorded).toHaveLength(1);
  });
  it("ADR 0079: takes a paper of words with no photo: the rows are typed, the recording linked", async () => {
    h.waiting = null;
    const p = (await rec.prepare({ ...input, waiting_paper_id: 6 }, ctx)) as Proposal;
    expect(h.stored).toEqual([]);
    expect(p.snapshot).toMatchObject({ files: [], log: [{ file: -1 }], waitingPaperId: 6 });
    await rec.execute({ ...input, waiting_paper_id: 6 }, beda, p.snapshot);
    expect(h.recorded[0]).toMatchObject({ how: { source: "WhatsApp paper #6" } });
    expect(h.linked).toEqual([[6, 9]]);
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
  const row = ["P1", "14002E13M13", "TN", "", "", "Side", "", "3", "", "", "", "", "1", "1", "", "", "", "", "", ""];

  it("changes only the columns named, on the row as read, and is out of date once the row changed", async () => {
    h.libRow = { version: "v1", cells: row };
    const input = { table: "parts", key: "P1", set: [{ column: "qty_per_unit", value: "2" }] };
    const p = (await lib.prepare(input, ctx)) as Proposal;
    const change = p.snapshot.change as { cells: string[]; version: string };
    expect(change.version).toBe("v1");
    expect(change.cells[13]).toBe("2");
    expect(change.cells.filter((c, i) => c !== row[i])).toEqual(["2"]);
    expect(await lib.recheck!(input, p.snapshot)).toBeNull();
    await lib.execute(input, beda, p.snapshot);
    expect(h.libSaved).toEqual([change]);
    h.libRow = { version: "v2", cells: row };
    expect(await lib.recheck!(input, p.snapshot)).toMatch(/changed/);
  });
  it("names the columns when one is not the table's", async () => {
    h.libRow = { version: "v1", cells: row };
    expect(await lib.prepare({ table: "parts", key: "P1", set: [{ column: "colour", value: "red" }] }, ctx)).toMatch(/not a column of Cut parts: part_id/);
  });
  it("deletes a row named by its key", async () => {
    h.libRow = { version: "v1", cells: row };
    const p = (await lib.prepare({ table: "parts", key: "P1", delete: true }, ctx)) as Proposal;
    expect(p).toMatchObject({ title: "Delete P1 in Cut parts", risk: "high", snapshot: { change: { cells: null, version: "v1" } } });
  });
});

describe("propose_library_parts (ADR 0075): a BoM's whole parts list on one card", () => {
  const parts = action("propose_library_parts");
  const input = {
    model: "B", mode: "add",
    parts: [
      { part_name: "Tank base", plan_group: "TN", thk_mm: 3, L_mm: 480, W_mm: 1216, qty_per_assy: 1, qty_per_unit: 1, machine: "Bodor" },
      { part_name: "Lifting lug", plan_group: "TC", thk_mm: "10", L_mm: 100, W_mm: 100, qty_per_assy: 2, qty_per_unit: 2 },
    ],
  };

  it("puts each part in the library's columns, one card line a part, and saves the rows the card showed", async () => {
    const p = (await parts.prepare(input, ctx)) as Proposal;
    expect(p.title).toBe("Add 2 cut parts of B");
    expect(p.changes.map((c) => c.label)).toEqual(["B-TN-001", "B-TC-002"]);
    expect(p.changes[0].after).toBe("Tank base · 3 × 480 × 1216 · 1 a unit · Bodor");
    expect(p.summary).toContain("w");
    const rows = p.snapshot.rows as string[][];
    expect(rows[1][7]).toBe("10"); // thk_mm, a number sent as text kept as the screen's cell
    expect(await parts.recheck!(input, p.snapshot)).toBeNull();
    await parts.execute(input, beda, p.snapshot);
    expect(h.partsSaved[0]).toEqual([{ model: "B", mode: "add", rows }, "s1"]);
    h.partsSig = "s2";
    expect(await parts.recheck!(input, p.snapshot)).toMatch(/changed/);
  });
  it("is a high-risk card when it puts a list in place of the BoM's parts", async () => {
    expect(((await parts.prepare({ ...input, mode: "replace" }, ctx)) as Proposal).risk).toBe("high");
  });
});
