import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

// The assistant's read of the production report (Beda 09-12 card: the chat reads the new report): the tracking engine's
// own numbers for a recorded day — the sheet's Tue 08-12-2026 (the same figures lib/tracking/tracking.test.ts pins) —
// through the screens' cached run, stubbed here.

const h = vi.hoisted(() => ({ report: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/tracking", () => ({ reportFor: h.report }));

import type { User } from "@prisma/client";
import { ENG, type TrackInputs } from "@/lib/tracking/engine";
import { serialOf } from "@/lib/tracking/views";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { cleanRows, getProductionReport, shown } from "@/lib/server/ai/tools/productionReport";

const inp = (): TrackInputs => JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8"));
const OUT = ENG.computeAll(inp());
const RD = serialOf("2026-12-08")!;
const ctx: ToolCtx = { user: { id: 1, name: "Sara", isAdmin: false, isOwner: false } as User, hidden: new Set(), now: new Date("2026-12-09T08:00:00Z"), todayISO: "2026-12-09", conversationId: 1 };
const run = async (i: Parameters<typeof getProductionReport.run>[0]) => JSON.parse((await getProductionReport.run(i, ctx)).text);

beforeEach(() => {
  vi.clearAllMocks();
  h.report.mockResolvedValue({ out: OUT, rd: RD, shift: { id: "full" }, days: [RD, RD - 1], inp: null, importedAt: new Date() });
});

describe("get_production_report", () => {
  it("gives the day's dashboard, delayed MOs, machines and departments as the engine computed them", async () => {
    const r = await run({});
    expect(h.report).toHaveBeenCalledWith(null, null);
    expect(r).toMatchObject({ day: "2026-12-08", shift: "full", recordedDays: ["2026-12-08", "2026-12-07"] });
    // the TX line's tile: planned 1359, done 796, remaining 563, 67 %, 29 delayed MOs (the sheet's own figures)
    expect(r.dashboard.lines.map((l: { line: string; Planned: { value: number } }) => [l.line, l.Planned.value])).toEqual([
      ["Transformers (TX)", 1359], ["LV panels (USS / PSS)", 254], ["Meter boxes (MB)", 12000],
    ]);
    expect(r.dashboard.lines[0]).toMatchObject({ Done: { value: 796 }, Remaining: { value: 563 }, Achievement: { value: "67%" }, "Delayed MOs": { value: 29 } });
    expect(r.dashboard.blocks.length).toBeGreaterThan(5);
    expect(r.delayed.count).toBe(29);
    expect(r.delayed.rows[1][1]).toBe("PF01/MO/48034-001");          // the MO cell's link is its text
    expect(r.machines.title).toContain("Day 11650 pcs");
    expect(r.departments[2]).toEqual(expect.arrayContaining(["Cutting", "21 units + 54 pcs"]));
  });

  it("reads only the parts asked, for the day and shift asked", async () => {
    const r = await run({ date: "2026-12-08", shift: "night", parts: ["delayed"] });
    expect(h.report).toHaveBeenCalledWith("2026-12-08", "night");
    expect(Object.keys(r).sort()).toEqual(["asked", "day", "delayed", "recordedDays", "shift"]);
  });

  it("says when the day asked is not recorded (the newest recorded day comes back)", async () => {
    expect((await run({ date: "2026-12-01" })).note).toContain("2026-12-01 is not a recorded day");
    expect((await run({ date: "2026-12-08" })).note).toBeUndefined();
  });

  it("says so when nothing is recorded yet", async () => {
    h.report.mockResolvedValue(null);
    expect((await getProductionReport.run({}, ctx)).text).toBe("No production is recorded in the app yet.");
  });
});

describe("the report's cells", () => {
  it("a link is its shown text; trailing blanks and blank rows go", () => {
    expect(shown('=HYPERLINK("#gid=1&range=B4:L76", "21 units + 54 pcs")')).toBe("21 units + 54 pcs");
    expect(shown('=HYPERLINK("#gid=1", "MO ""A""")')).toBe('MO "A"');
    expect(shown(7)).toBe(7);
    expect(cleanRows([["D", 1, "", ""], ["", ""], ["S", "x"]], 10)).toEqual([["D", 1], ["S", "x"]]);
    expect(cleanRows([["a"], ["b"], ["c"]], 2)).toEqual([["a"], ["b"]]);
  });
});
