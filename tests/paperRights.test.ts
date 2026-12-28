import { describe, expect, it, vi } from "vitest";

// Who records papers (#271, audit PERM-1 / PERM-2): the recording key, tickable like any other, and the screen it is
// done on — Read papers on a Plan Tracker the person sees (a production row only on a line whose sheet they see), the
// Log's fix / void on the Log.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/auth", () => ({
  hasPerm: (u: { perms: string[] }, k: string) => u.perms.includes(k),
  hiddenTabsOf: (u: { hidden: string[] }) => new Set(u.hidden),
}));

import type { User } from "@prisma/client";
import { userCan } from "@/lib/server/access";
import { fixLines, mayOpenPapers, recordLines } from "@/lib/server/paperRights";
import { PERM_KEYS } from "@/lib/domain/permissions";
import { INTAKE_PERM } from "@/lib/tracking/intake";

const as = (perms: string[], hidden: string[] = []) => ({ perms, hidden }) as unknown as User;
const KEY = [INTAKE_PERM];
const records = (u: User) => userCan(u, "papers.record");
const fixes = (u: User) => userCan(u, "papers.fix");

describe("recording papers", () => {
  it("is a key the owner can tick", () => {
    expect(PERM_KEYS.has(INTAKE_PERM)).toBe(true);
  });
  it("records on a Plan Tracker the person sees — the Dashboard does not matter any more", () => {
    expect(records(as(KEY, ["report.production"]))).toBe(true);
    expect(records(as(KEY, ["tracker"]))).toBe(true);                       // the LV sheet
    expect(records(as(KEY, ["tracker", "tracker.lv"]))).toBe(true);           // the MB sheet
    expect(records(as(KEY, ["tracker", "tracker.lv", "tracker.mb"]))).toBe(false);
    expect(records(as([], []))).toBe(false);
  });
  it("records a line's rows only on the lines whose sheet the person sees", () => {
    expect([...recordLines(as(KEY, ["tracker"]))]).toEqual(["LV", "MB"]);
    expect([...recordLines(as(KEY, ["tracker.lv", "tracker.mb"]))]).toEqual(["TR"]);
    expect([...recordLines(as(KEY, []))]).toEqual(["TR", "LV", "MB"]);
  });
  it("fixes and voids on the Log for whom sees the Log, on the lines whose Plan Tracker they see (#635)", () => {
    expect(fixes(as(KEY, ["tracker", "tracker.lv"]))).toBe(true);
    expect([...fixLines(as(KEY, ["tracker", "tracker.lv"]))]).toEqual(["MB"]);
    expect([...fixLines(as(KEY, []))]).toEqual(["TR", "LV", "MB"]);
    expect(fixes(as(KEY, ["tracker", "tracker.lv", "tracker.mb"]))).toBe(false);
    expect(fixes(as(KEY, ["log"]))).toBe(false);
    expect(fixes(as([], []))).toBe(false);
  });
});

describe("mayOpenPapers", () => {
  it("opens the kept papers to whom sees the Log or records papers", () => {
    expect(mayOpenPapers(as([], ["tracker", "tracker.lv", "tracker.mb"]))).toBe(true);
    expect(mayOpenPapers(as(KEY, ["log"]))).toBe(true);
    expect(mayOpenPapers(as([], ["log"]))).toBe(false);
    expect(mayOpenPapers(as(KEY, ["log", "tracker", "tracker.lv", "tracker.mb"]))).toBe(false);
  });
});
