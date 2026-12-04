import { describe, expect, it, vi } from "vitest";

// What an MO rename moves (lib/server/orderRename.ts): every table that files
// a record under the plan's MO, and nothing of the ERP's own numbers.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { RENAMED_TABLES, moTaken, moveOrderRecords } from "@/lib/server/orderRename";

const MODELS = ["masterOrder", "planOrder", "planSchedule", "handoverEntry", "worklistDateOverride", "worklistLineHide", "worklistPush", "worklistMachine", "returnEntry", "queueNote", "runOrderEntry", "partRecord", "productionLogLine", "sheetCutLog", "nestRunPart", "floorReminder", "closedBaseline", "closeoutEntry", "materialUsage", "moMaterialBom", "moMaterialSpec", "moMaterialEntry"];
const fakeDb = (counts: Record<string, number> = {}) =>
  Object.fromEntries(MODELS.map((m) => [m, { count: vi.fn(async () => counts[m] ?? 0), updateMany: vi.fn(async () => ({ count: 1 })) }])) as unknown as Record<string, { count: ReturnType<typeof vi.fn>; updateMany: ReturnType<typeof vi.fn> }>;

describe("moveOrderRecords", () => {
  it("moves the MO in every table that files records under it", async () => {
    const db = fakeDb();
    await moveOrderRecords(db as never, "PF01/MO/1", "pf01/mo/2");
    expect(RENAMED_TABLES).toHaveLength(21);
    expect(db.handoverEntry.updateMany).toHaveBeenCalledWith({ where: { mo: "PF01/MO/1" }, data: { mo: "pf01/mo/2" } });
    expect(db.planOrder.updateMany).toHaveBeenCalledWith({ where: { mo: "PF01/MO/1" }, data: { mo: "pf01/mo/2" } });
    // the Closed log keeps the plan's MO as orderMo — its closeoutMo is the ERP's own number, untouched
    expect(db.closeoutEntry.updateMany).toHaveBeenCalledWith({ where: { orderMo: "PF01/MO/1" }, data: { orderMo: "pf01/mo/2" } });
    // a material line's own MO is another series; only the order it was made under moves
    expect(db.materialUsage.updateMany).toHaveBeenCalledWith({ where: { parentMo: "PF01/MO/1" }, data: { parentMo: "pf01/mo/2" } });
    // the 🧱 material keeps MOs in upper case
    expect(db.moMaterialBom.updateMany).toHaveBeenCalledWith({ where: { mo: { equals: "PF01/MO/1", mode: "insensitive" } }, data: { mo: "PF01/MO/2" } });
    // the order's own row is the caller's
    expect(db.masterOrder.updateMany).not.toHaveBeenCalled();
    for (const m of MODELS.filter((x) => x !== "masterOrder")) expect(db[m].updateMany, m).toHaveBeenCalledTimes(1);
  });
});

describe("moTaken", () => {
  it("names what is already filed under an MO, any case, the order first", async () => {
    expect(await moTaken("PF01/MO/9", fakeDb() as never)).toEqual([]);
    const db = fakeDb({ masterOrder: 1, handoverEntry: 3, moMaterialEntry: 2 });
    expect(await moTaken("pf01/mo/9", db as never)).toEqual(["an order in the registry", "3 Daily log entries", "2 🧱 material entries"]);
    expect(db.handoverEntry.count).toHaveBeenCalledWith({ where: { mo: { equals: "pf01/mo/9", mode: "insensitive" } } });
  });
});
