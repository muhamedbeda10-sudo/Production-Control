import { beforeEach, describe, expect, it, vi } from "vitest";

// Confirm on Read papers records a production row only on a line whose Plan Tracker the person sees (#271, audit
// PERM-2): the rows on another line are named, and nothing is recorded.

const h = vi.hoisted(() => ({ me: null as unknown, record: vi.fn(), inputs: vi.fn(), stages: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({
  getCurrentUser: async () => h.me,
  hasPerm: (u: { perms: string[] }, k: string) => u.perms.includes(k),
  hiddenTabsOf: (u: { hidden: string[] }) => new Set(u.hidden),
}));
vi.mock("@/lib/server/tracking", () => ({ recordPapers: h.record, trackingInputs: h.inputs, intakeStageWarnings: h.stages, papersOfDay: vi.fn(), reviewPaperFlags: vi.fn() }));
vi.mock("@/lib/server/uploads", () => ({ paperUrl: vi.fn() }));
vi.mock("@/lib/server/importFiles", () => ({ sealedFileRef: () => null }));
vi.mock("@/lib/server/errors", async (real) => ({ ...(await real<typeof import("@/lib/server/errors")>()), userMessage: (e: Error) => e.message }));

import { recordIntake } from "@/app/report/intakeActions";
import type { LogDraft } from "@/lib/tracking/intake";
import { forbiddenText } from "@/lib/server/access";

const plan = (n: number, at: number, mo: string) => Object.assign(Array(n).fill(""), { [at]: mo });
const draft = (mo: string, fg = ""): LogDraft => ({ sure: true, date: "2026-12-08", shift: "Day", stage: "Cutting", machine: "Laser", fg, part: "Tank", qty: 5, partsNo: "", mo, bom: "", note: "", file: -1 });

beforeEach(() => {
  vi.clearAllMocks();
  h.stages.mockImplementation(async (log: unknown[]) => ({ ahead: log.map(() => []), warn: log.map(() => []) }));
  h.inputs.mockResolvedValue({ lists: [[]], plans: { TX: [plan(10, 7, "PF01/MO/48034-001")], LV: [plan(8, 5, "PF01/MO/51000-002")], MB: [] } });
});

describe("recordIntake by line", () => {
  it("names the rows on a line whose Plan Tracker the person does not see, and records nothing", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: ["tracker"] };
    const r = await recordIntake({ log: [draft("51000-002"), draft("48034-001"), draft("", "FG-12007")], att: [], files: [] });
    expect(r).toMatchObject({ ok: false, code: "forbidden", error: expect.stringContaining("Production rows 2, 3: on a line") });
    expect(h.record).not.toHaveBeenCalled();
  });
  it("refuses whom sees no Plan Tracker before reading anything", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: ["tracker", "tracker.lv", "tracker.mb"] };
    expect(await recordIntake({ log: [draft("51000-002")], att: [], files: [] })).toEqual({ ok: false, code: "forbidden", error: forbiddenText("papers.record") });
    expect(h.inputs).not.toHaveBeenCalled();
  });
  it("a Confirm refused for its flagged rows answers the flags beside the sentence (ADR 0035's detail)", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: [] };
    const flags = { log: [{ kind: "recorded" }], att: [] };
    h.record.mockResolvedValue({ ok: false, flags });
    const r = await recordIntake({ log: [draft("48034-001")], att: [], files: [] });
    expect(r).toEqual({ ok: false, code: "conflict", error: expect.stringContaining("1 row is already recorded"), detail: flags });
  });
  it("ADR 0041: a row ahead of the stage before it is recorded only with its reason, kept in its note (#401)", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: [] };
    const ahead = ["Cutting not finished: Cutting has 2 Tank on PF01/MO/48034-001, Welding would have 5"];
    h.stages.mockResolvedValue({ ahead: [[], ahead], warn: [[], []] });
    const weld = { ...draft("48034-001"), stage: "Welding" };
    const r = await recordIntake({ log: [{ ...draft("48034-001"), ahead: "stray" }, weld], att: [], files: [] });
    expect(r).toEqual({ ok: false, code: "conflict", error: `Production row 2: ahead of the stage before (${ahead[0]}). Say why on the row, or fix it.`, detail: { ahead: [[], ahead], warn: [[], []] } });
    expect(h.record).not.toHaveBeenCalled();

    h.record.mockResolvedValue({ ok: true, log: 2, att: 0, recording: 1, replaced: 0 });
    expect(await recordIntake({ log: [{ ...draft("48034-001"), ahead: "stray" }, { ...weld, ahead: "cut on paper 12" }], att: [], files: [] })).toMatchObject({ ok: true });
    const notes = h.record.mock.calls[0][0].log.map((x: { cells: unknown[] }) => x.cells[7]);
    expect(notes).toEqual(["typed in the app", "ahead of the stage before: cut on paper 12 · typed in the app"]);
  });
  it("rows naming no MO and no FG are not checked for a stage ahead (#401: a warning only on the review)", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: [] };
    h.record.mockResolvedValue({ ok: true, log: 1, att: 0, recording: 1, replaced: 0 });
    expect(await recordIntake({ log: [{ ...draft(""), stage: "Welding", ahead: "stray" }], att: [], files: [] })).toMatchObject({ ok: true });
    expect(h.stages).not.toHaveBeenCalled();
    expect(h.record.mock.calls[0][0].log[0].cells[7]).toBe("typed in the app");
  });
  it("a Confirm that fails on the server, at any step, says the rows are kept", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: [] };
    h.inputs.mockRejectedValue(new Error("The database did not answer."));
    expect(await recordIntake({ log: [draft("48034-001")], att: [], files: [] }))
      .toEqual({ ok: false, code: "error", error: "The database did not answer. Your rows are still here: press Confirm again." });
  });
});
