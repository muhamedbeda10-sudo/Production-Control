import { beforeEach, describe, expect, it, vi } from "vitest";

// Recording papers (lib/server/paperIntake.ts, the path of the API's propose_record_papers since Record papers left the
// app, #625): a production row only on a line whose Plan Tracker the person sees (#271, audit PERM-2), a row ahead of
// the stage before recorded with no reason asked (ADR 0090, superseding ADR 0041), flagged rows refused with their flags. ADR 0082: the one way in.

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

import { recordPaperRows } from "@/lib/server/paperIntake";
import type { LogDraft } from "@/lib/tracking/intake";
import { NO_SETTINGS } from "@/lib/tracking/engine/inputs/tables";
import { Refusal } from "@/lib/server/action";

const plan = (n: number, at: number, mo: string) => Object.assign(Array(n).fill(""), { [at]: mo });
const draft = (mo: string, fg = ""): LogDraft => ({ sure: true, date: "2026-12-08", shift: "Day", stage: "Cutting", machine: "Laser", fg, part: "Tank", qty: 5, partsNo: "", mo, bom: "", note: "", file: -1 });

const rec = (me: unknown, log: LogDraft[]) => recordPaperRows({ log, att: [], files: [] }, me as never);

beforeEach(() => {
  vi.clearAllMocks();
  h.stages.mockImplementation(async (log: unknown[]) => ({ ahead: log.map(() => []), warn: log.map(() => []) }));
  h.inputs.mockResolvedValue({ settings: NO_SETTINGS, plans: { TX: [plan(10, 7, "PF01/MO/48034-001")], LV: [plan(8, 5, "PF01/MO/51000-002")], MB: [] } });
});

describe("recordPaperRows", () => {
  it("names the rows on a line whose Plan Tracker the person does not see, and records nothing", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: ["tracker"] };
    await expect(rec(h.me, [draft("51000-002"), draft("48034-001"), draft("", "FG-12007")])).rejects.toMatchObject({ code: "forbidden", message: expect.stringContaining("Production rows 2, 3: on a line") });
    expect(h.record).not.toHaveBeenCalled();
  });
  it("refuses flagged rows with the flags beside the sentence (ADR 0035's detail)", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: [] };
    const flags = { log: [{ kind: "recorded", again: true, replaces: false }], att: [] };
    h.record.mockResolvedValue({ ok: false, flags });
    const r = await rec(h.me, [draft("48034-001")]);
    expect(r).toBeInstanceOf(Refusal);
    expect(r).toMatchObject({ code: "conflict", error: expect.stringContaining('1 row looks already recorded (marked): remove it, or tick "record anyway" on the row.'), detail: flags });
  });
  it("ADR 0090: a row ahead of the stage before is recorded with no reason; a reason given is kept in its note", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: [] };
    const ahead = ["Cutting not finished: Cutting has 2 Tank on PF01/MO/48034-001, Welding would have 5"];
    h.stages.mockResolvedValue({ ahead: [[], ahead], warn: [[], []] });
    const weld = { ...draft("48034-001"), stage: "Welding" };
    h.record.mockResolvedValue({ ok: true, log: 2, att: 0, recording: 1, replaced: 0 });
    expect(await rec(h.me, [{ ...draft("48034-001"), ahead: "stray" }, weld])).toMatchObject({ log: 2, recording: 1 });
    expect(await rec(h.me, [{ ...draft("48034-001"), ahead: "stray" }, { ...weld, ahead: "cut on paper 12" }])).toMatchObject({ log: 2, recording: 1 });
    const notes = (n: number) => h.record.mock.calls[n][0].log.map((x: { cells: unknown[] }) => x.cells[7]);
    expect(notes(0)).toEqual(["typed in the app", "typed in the app"]);
    expect(notes(1)).toEqual(["typed in the app", "ahead of the stage before: cut on paper 12 · typed in the app"]);
  });
  it("rows naming no MO and no FG are not checked for a stage ahead (#401: a warning only on the review)", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: [] };
    h.record.mockResolvedValue({ ok: true, log: 1, att: 0, recording: 1, replaced: 0 });
    expect(await rec(h.me, [{ ...draft(""), stage: "Welding", ahead: "stray" }])).toMatchObject({ log: 1 });
    expect(h.stages).not.toHaveBeenCalled();
    expect(h.record.mock.calls[0][0].log[0].cells[7]).toBe("typed in the app");
  });
  it("a recording that fails on the server says so (nothing written)", async () => {
    h.me = { id: 1, name: "Sara", perms: ["report.record"], hidden: [] };
    h.record.mockRejectedValue(new Error("The database did not answer."));
    await expect(rec(h.me, [draft("48034-001")])).rejects.toMatchObject({ code: "error", message: "The database did not answer." });
  });
});
