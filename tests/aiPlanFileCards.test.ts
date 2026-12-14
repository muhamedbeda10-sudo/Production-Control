import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { xlsxOf } from "./xlsxOf";

// A plan's Excel file through the API (#603): the account's file (POST /api/v1/files) brought in on a card made and
// saved by the screens' own functions — a monthly plan file as Plan orders reviews and saves it, the weekly delivery
// plan as the Orders Registry imports it (a dry run on the card, the import on Approve). Against a stubbed database.

const h = vi.hoisted(() => ({
  file: vi.fn(), read: vi.fn(), typed: vi.fn(), review: vi.fn(), save: vi.fn(), importWeeklyPlan: vi.fn(),
  importFile: { findMany: vi.fn(), create: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { aiFile: { findFirst: h.file }, importFile: h.importFile } }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: (u: { perms: string[] }, k: string) => u.perms.includes(k) }));
vi.mock("@/lib/server/planFiles", () => ({ readMonthlyPlanFile: h.read, typedOrderPlanFile: h.typed, MONTHLY_PLANS: ["TX", "LV", "MB"] }));
vi.mock("@/lib/server/tracking", () => ({ reviewPlanFile: h.review, savePlanFile: h.save }));
vi.mock("@/lib/server/import", () => ({ importWeeklyPlan: h.importWeeklyPlan }));

const { PLAN_FILE_TOOLS } = await import("@/lib/server/ai/tools/planFileActions");
const { AI_ACTIONS } = await import("@/lib/server/ai/tools");
const [monthly, weekly, order] = PLAN_FILE_TOOLS.map((t) => AI_ACTIONS.get(t.name)!);

const BEDA = { id: 1, name: "Beda", email: "b@x.test", isAdmin: true, perms: ["plans.import"] };
const ctx = { user: BEDA, hidden: new Set<string>(), now: new Date("2026-12-13T08:00:00Z"), todayISO: "2026-12-13" };
const WEEK = await xlsxOf({ "week-51": [["Weekly plan"], [], [], [], ["BOM", "SOI", "MO"], ["B1", "S1", "MO/1"]] });
const TX_FILE = { line: "TX", issues: [] };
const REVIEW = {
  at: 42, line: "TX", month: "12-2026",
  added: [{ mo: "50001-001", bom: "14002E13M13", qty: 10, remark: "", marked: [], unknownBom: false }],
  changed: [{ mo: "50000-001", set: [{ field: "qty", was: 5, now: 0 }], kept: [], cancel: true, model: false, done: 0 }],
  notInFile: [], otherMonth: [], moved: [], units: { mos: [80, 80], qty: [900, 905] }, reasonAsked: null, skipped: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-12-13T08:00:00Z"), toFake: ["Date"] });
  h.file.mockResolvedValue({ id: 5, name: "TX plan 12-2026.xlsx", size: WEEK.length, sha256: "x", type: "xlsx", data: WEEK });
  h.read.mockResolvedValue({ file: TX_FILE });
  h.typed.mockResolvedValue({ file: TX_FILE });
  h.review.mockResolvedValue(REVIEW);
  h.save.mockResolvedValue({ added: 1, changed: 1 });
  h.importWeeklyPlan.mockResolvedValue({ ok: true, planNo: 51, sheetName: "week-51", orderCount: 12, scheduleCount: 30, replacedOrders: 11 });
  h.importFile.findMany.mockResolvedValue([]);
  h.importFile.create.mockResolvedValue({ id: 9 });
});

describe("#603: a monthly plan file on a card", () => {
  it("is the account's own Excel file, read by its name and reviewed as Plan orders reviews it", async () => {
    const card = await monthly.prepare({ file_id: 5, plan: "TX", fix: ["50000-001"] }, ctx as never);
    expect(h.file.mock.calls[0][0].where).toEqual({ id: 5, userId: 1, kind: "excel" });
    expect(h.read).toHaveBeenCalledWith("TX", expect.any(ArrayBuffer), "TX plan 12-2026.xlsx");
    expect(h.review).toHaveBeenCalledWith(TX_FILE, new Set(["50000-001"]));
    expect(card).toMatchObject({ risk: "high", snapshot: { at: 42 } });
    const lines = (card as { changes: { label: string; after: string }[] }).changes;
    expect(lines).toContainEqual(expect.objectContaining({ label: "Orders added", after: "1: 50001-001 (10)" }));
    expect(lines).toContainEqual(expect.objectContaining({ label: "Orders cancelled", after: "1: 50000-001" }));
  });
  it("says why when the file is someone else's, refused by its reader, or changes nothing", async () => {
    h.file.mockResolvedValueOnce(null);
    expect(await monthly.prepare({ file_id: 6, plan: "LV" }, ctx as never)).toMatch(/not an Excel file this account sent/);
    h.read.mockResolvedValueOnce({ issues: ["Row 4: no MO."] });
    expect(await monthly.prepare({ file_id: 5, plan: "MB" }, ctx as never)).toBe("The file cannot go in as it is: Row 4: no MO.");
    h.review.mockResolvedValueOnce({ ...REVIEW, added: [], changed: [] });
    expect(await monthly.prepare({ file_id: 5, plan: "TX" }, ctx as never)).toMatch(/already reads as/);
    expect(h.save).not.toHaveBeenCalled();
  });
  it("approved, is saved as the screen saves it, on the list it was reviewed against", async () => {
    const said = await monthly.execute({ file_id: 5, plan: "TX", fix: [] }, BEDA as never, { at: 42 });
    expect(h.save).toHaveBeenCalledWith(TX_FILE, 42, { id: 1, name: "Beda" }, "TX plan 12-2026.xlsx", { fix: new Set(), reason: "as the plan file TX plan 12-2026.xlsx" });
    expect(said).toMatch(/1 orders added, 1 changed/);
    h.save.mockResolvedValueOnce({ stale: true });
    await expect(monthly.execute({ file_id: 5, plan: "TX" }, BEDA as never, { at: 41 })).rejects.toMatchObject({ code: "stale" });
  });
});

describe("#603: the weekly delivery plan on a card", () => {
  const input = { file_id: 5, plan_no: 51, first_oven_day: "2026-12-14" };

  it("shows the importer's dry run, and imports nothing until Approve", async () => {
    const card = await weekly.prepare(input, ctx as never);
    expect(h.importWeeklyPlan).toHaveBeenCalledWith(expect.any(ArrayBuffer), 51, expect.any(Date), "week-51", true, undefined);
    expect(card).toMatchObject({ title: expect.stringContaining("weekly plan 51"), changes: expect.arrayContaining([{ label: "Orders read", after: "12" }]) });
    expect(h.importFile.create).not.toHaveBeenCalled();
  });
  it("approved, imports for real as the person and keeps the file's hash", async () => {
    await weekly.execute(input, BEDA as never, {});
    expect(h.importWeeklyPlan.mock.calls.at(-1)!.slice(4)).toEqual([false, { id: 1, name: "Beda", fileName: "TX plan 12-2026.xlsx" }]);
    expect(h.importFile.create).toHaveBeenCalled();
  });
  it("holds the same checks as the Orders Registry: an admin with the key, a real first day, a file not imported before", async () => {
    expect(await weekly.prepare(input, { ...ctx, user: { ...BEDA, isAdmin: false } } as never)).toBe("You may not import plans.");
    expect(await weekly.prepare(input, { ...ctx, user: { ...BEDA, perms: [] } } as never)).toMatch(/ask the owner for its import key/);
    expect(await weekly.prepare({ ...input, first_oven_day: "2027-06-01" }, ctx as never)).toMatch(/بعيد قوي/);
    h.file.mockResolvedValueOnce({ id: 5, name: "notes.xlsx", data: Buffer.from("not a workbook") });
    expect(await weekly.prepare(input, ctx as never)).toMatch(/not an Excel workbook/);
    h.importFile.findMany.mockResolvedValue([{ id: 4, sha256: createHash("sha256").update(WEEK).digest("hex"), createdAt: new Date("2026-12-10T09:00:00Z"), by: "Ali", about: "plan 51", lines: 12, again: false }]);
    expect(await weekly.prepare(input, ctx as never)).toMatch(/already imported/);
    expect(await weekly.prepare({ ...input, again: true }, ctx as never)).toMatchObject({ summary: expect.stringContaining("Imported before") });
  });
});

describe("ADR 0082: one plan order by hand on a card (#625)", () => {
  const cancel = { plan: "TX" as const, mo: "50000-001", qty: 0, reason: "customer cancelled" };
  const CANCEL_REVIEW = { ...REVIEW, added: [], reasonAsked: "Say why the order is cancelled." };

  it("reads the typed order as the plan's form did and shows what it changes", async () => {
    h.review.mockResolvedValueOnce(CANCEL_REVIEW);
    const card = await order.prepare(cancel, ctx as never);
    expect(h.typed).toHaveBeenCalledWith({ plan: "TX", order: expect.objectContaining({ mo: "50000-001", qty: 0, month: "" }) });
    expect(card).toMatchObject({ title: "Change 50000-001 in the transformer plan (12-2026)", risk: "high", snapshot: { at: 42 } });
    expect((card as { changes: { label: string; after: string }[] }).changes).toContainEqual(expect.objectContaining({ label: "Orders cancelled", after: "1: 50000-001" }));
  });
  it("asks for the reason of a cancel, and names what the readers refuse", async () => {
    h.review.mockResolvedValueOnce(CANCEL_REVIEW);
    expect(await order.prepare({ ...cancel, reason: undefined }, ctx as never)).toBe("Say why the order is cancelled. Ask the person and send it in reason.");
    h.typed.mockResolvedValueOnce({ issues: ["pick the plan month", "the BoM is needed"] });
    expect(await order.prepare({ plan: "TX", mo: "59999-001", qty: 5 }, ctx as never)).toBe("Fix these first: pick the plan month; the BoM is needed.");
  });
  it("an LV / MB order goes as the panels' form, and approved is saved with its reason", async () => {
    await order.prepare({ plan: "MB", mo: "16637-001", qty: 12, month: "Dec-2026", product: "DMB", fg: "FG-LV-B-DMB-000002" }, ctx as never);
    expect(h.typed).toHaveBeenLastCalledWith({ plan: "MB", order: expect.objectContaining({ product: "DMB", fg: "FG-LV-B-DMB-000002", qty: 12, month: "Dec-2026" }) });
    const said = await order.execute(cancel, BEDA as never, { at: 42 });
    expect(h.save).toHaveBeenLastCalledWith(TX_FILE, 42, { id: 1, name: "Beda" }, "typed through the API", { reason: "customer cancelled" });
    expect(said).toMatch(/50000-001 saved in the transformer plan/);
  });
});
