import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Cell, TrackInputs } from "@/lib/tracking/engine";
import type { MapLineFields } from "@/lib/tracking/partsMap";

// A map's lines by hand (#386) against a real PostgreSQL, on the inputs of 09-12: any map of a line shown; a line
// added, edited, voided and put back, each reviewed (the engine run with and without it) and saved under the tracking
// lock, never deleted, a Change history row each, refused when the inputs moved since the review.
// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("#386: a parts map's lines by hand on a real database", () => {
  let T: typeof import("@/lib/server/tracking");
  let M: typeof import("@/lib/server/partsMap");
  let db: typeof import("@/lib/db").prisma;
  const by = { id: null, name: "Test" };
  const BOM = "12011E18M14"; // a BoM of the TX plan with no map on 09-12
  const line: MapLineFields = { component: "tank", partNo: 1, name: "Tank body", pcs: 1, key: true, bent: true, libNames: [] };
  const at = async () => (await db.trackMeta.findUniqueOrThrow({ where: { id: 1 } })).importedAt.getTime();

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    T = await import("@/lib/server/tracking");
    M = await import("@/lib/server/partsMap");
    db = (await import("@/lib/db")).prisma;
    await db.$executeRawUnsafe(`TRUNCATE "TrackRow", "TrackRecording", "TrackMeta", "AuditLog" RESTART IDENTITY CASCADE`);
    const inp: TrackInputs = JSON.parse(gunzipSync(readFileSync(new globalThis.URL("fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString());
    await T.saveInputs(inp, "file", "Test");
  }, 120_000);
  afterAll(async () => { await db?.$disconnect(); });

  it("lists each line's maps: the TR BoMs (with a map or in the plan), the LV and MB generic maps", async () => {
    const tr = (await M.partsMapView("TR", BOM))!;
    expect(tr.model).toBe(BOM);
    expect(tr.rows).toEqual([]);
    expect(tr.models.find((m) => m.model === BOM)).toMatchObject({ lines: 0 });
    expect(tr.models.filter((m) => m.lines > 0).length).toBeGreaterThan(50);
    expect(tr.parts).toContain("Tank");
    const lv = (await M.partsMapView("LV", "uss"))!;
    expect(lv.models.map((m) => m.model)).toEqual(expect.arrayContaining(["USS", "PSS"]));
    expect(lv.model).toBe("USS");
    expect(lv.rows.length).toBe(30);
    expect(lv.parts).toContain("ENCLOSURE");
    const mb = (await M.partsMapView("MB", "MB"))!;
    expect(mb.rows.length).toBe(12);
    expect(mb.models.map((m) => m.model)).toEqual(["MB"]);
  });

  it("adds a line: reviewed first, then saved as an app row with its history", async () => {
    const change = { kind: "add" as const, line: "TR" as const, model: BOM.toLowerCase(), fields: line };
    const review = await M.reviewMapChange(change);
    if ("error" in review) throw new Error(review.error);
    expect(review.at).toBe(await at());
    expect(await M.saveMapChange(change, review.at, by, "")).toEqual({ ok: true });
    const v = (await M.partsMapView("TR", BOM))!;
    expect(v.rows).toMatchObject([{ component: "Tank", partNo: 1, name: "Tank body", pcs: 1, key: true, bent: true, confidence: "Typed", app: true, changed: false, voided: null }]);
    const row = await db.trackRow.findUniqueOrThrow({ where: { id: v.rows[0].id } });
    expect((row.cells as Cell[]).slice(0, 2)).toEqual(["TX", BOM]);
    expect(row.rowNo).toBeGreaterThanOrEqual(1_000_000);
    expect(await T.trackingInputs().then((i) => i!.pmap.at(-1)!.slice(0, 4))).toEqual(["TX", BOM, "Tank", 1]);
    const audit = await db.auditLog.findMany({ where: { table: "TrackRow", rowId: String(row.id) } });
    expect(audit.map((a) => [a.action, a.subject, a.line])).toEqual([["insert", `Parts map ${BOM} · Tank #1`, "TR"]]);
  });

  it("refuses a second line on the same component and part #, and a stale review", async () => {
    const twice = await M.reviewMapChange({ kind: "add", line: "TR", model: BOM, fields: { ...line, name: "again" } });
    expect(twice).toEqual({ error: "The line: Tank #1 is on this map already." });
    const id = (await M.partsMapView("TR", BOM))!.rows[0].id;
    const change = { kind: "edit" as const, line: "TR" as const, id, fields: { ...line, pcs: 2 } };
    expect(await M.saveMapChange(change, (await at()) - 1, by, "")).toEqual({ stale: true });
    // another line's map: refused
    expect(await M.reviewMapChange({ ...change, line: "LV" })).toEqual({ error: "This line belongs to another line's map." });
  });

  it("edits a line in place, before and after in Change history with the reason", async () => {
    const id = (await M.partsMapView("TR", BOM))!.rows[0].id;
    const change = { kind: "edit" as const, line: "TR" as const, id, fields: { ...line, pcs: 2, key: false } };
    const review = await M.reviewMapChange(change);
    if ("error" in review) throw new Error(review.error);
    expect(await M.saveMapChange(change, review.at, by, "two per unit")).toEqual({ ok: true });
    expect((await M.partsMapView("TR", BOM))!.rows[0]).toMatchObject({ pcs: 2, key: false, changed: true });
    const a = await db.auditLog.findFirstOrThrow({ where: { table: "TrackRow", rowId: String(id), action: "update" } });
    expect([a.reason, a.changed]).toEqual(["two per unit", ["pcs", "key"]]);
    expect(await M.reviewMapChange(change)).toEqual({ error: "Nothing was changed." });
  });

  it("voids a line (kept, blank to the engine), then puts it back", async () => {
    const id = (await M.partsMapView("TR", BOM))!.rows[0].id;
    const voiding = { kind: "void" as const, line: "TR" as const, id };
    expect(await M.saveMapChange(voiding, await at(), by, "")).toEqual({ error: "Say why the line is voided." });
    expect(await M.saveMapChange(voiding, await at(), by, "not on this BOM")).toEqual({ ok: true });
    const v = (await M.partsMapView("TR", BOM))!;
    expect(v.rows[0].voided).toMatchObject({ by: "Test", reason: "not on this BOM" });
    expect(v.models.find((m) => m.model === BOM)!.lines).toBe(0);
    expect((await T.trackingInputs())!.pmap.at(-1)!.every((c) => c === "")).toBe(true);
    expect(await M.reviewMapChange({ kind: "edit", line: "TR", id, fields: line })).toEqual({ error: "Put the line back before editing it." });
    // a new Tank #1 while it is voided: it cannot come back over it
    const other = { kind: "add" as const, line: "TR" as const, model: BOM, fields: { ...line, name: "Other" } };
    expect(await M.saveMapChange(other, await at(), by, "")).toEqual({ ok: true });
    expect(await M.reviewMapChange({ kind: "restore", line: "TR", id })).toEqual({ error: "Tank #1 is on this map again since: void that line first, or keep this one voided." });
    const otherId = (await M.partsMapView("TR", BOM))!.rows.find((r) => r.name === "Other")!.id;
    expect(await M.saveMapChange({ kind: "void", line: "TR", id: otherId }, await at(), by, "twice")).toEqual({ ok: true });
    expect(await M.saveMapChange({ kind: "restore", line: "TR", id }, await at(), by, "")).toEqual({ ok: true });
    expect((await M.partsMapView("TR", BOM))!.rows.find((r) => r.id === id)!.voided).toBeNull();
    expect(await db.trackRow.count({ where: { tab: "pmap", id: { in: [id, otherId] } } })).toBe(2);
  });

  it("changes the LV panels' generic map, on its own line", async () => {
    const [first] = (await M.partsMapView("LV", "USS"))!.rows;
    const change = { kind: "edit" as const, line: "LV" as const, id: first.id, fields: { component: first.component, partNo: first.partNo, name: `${first.name} (checked)`, pcs: first.pcs, key: first.key, bent: first.bent, libNames: first.libNames } };
    expect(await M.saveMapChange(change, await at(), by, "")).toEqual({ ok: true });
    const a = await db.auditLog.findFirstOrThrow({ where: { table: "TrackRow", rowId: String(first.id) } });
    expect([a.line, a.subject]).toEqual(["LV", `Parts map USS · ${first.component} #${first.partNo}`]);
    expect(await M.partsMapRowLine(first.id)).toBe("LV");
    expect(await M.partsMapRowLine(Number.NaN)).toBeNull();
  });
});
