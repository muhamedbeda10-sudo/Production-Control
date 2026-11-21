import { describe, it, expect, vi } from "vitest";

// ---- the day a record made now lands on ----
// The pure rule is lib/domain/recordingSlot.test.ts's. Here: what the server
// hands the Daily log — the day as it stores it, no shift, and nothing read
// from the database to decide it.

vi.mock("server-only", () => ({}));

import { getDatedSlot, getRecordingSlot } from "@/lib/server/recordingSlot";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** A moment on the factory's clock in November (UTC+2). */
const cairo = (iso: string, hhmm: string) => new Date(`${iso}T${hhmm}:00+02:00`);

describe("getRecordingSlot", () => {
  it("is today, morning or evening, with no shift — as the Daily log stores the day", async () => {
    expect(await getRecordingSlot(cairo("2026-11-18", "08:20"))).toEqual({ dayISO: "2026-11-18", shift: null, date: day("2026-11-18") });
    expect(await getRecordingSlot(cairo("2026-11-18", "21:00"))).toEqual({ dayISO: "2026-11-18", shift: null, date: day("2026-11-18") });
    // a Saturday morning is Saturday's, not the Thursday before it
    expect(await getRecordingSlot(cairo("2026-11-21", "08:00"))).toEqual({ dayISO: "2026-11-21", shift: null, date: day("2026-11-21") });
  });
});

describe("getDatedSlot", () => {
  it("keeps a day said outright, else today — never a shift", async () => {
    expect(await getDatedSlot("2026-11-10", cairo("2026-11-18", "14:00"))).toEqual({ dayISO: "2026-11-10", shift: null, date: day("2026-11-10") });
    expect(await getDatedSlot("", cairo("2026-11-18", "08:00"))).toEqual({ dayISO: "2026-11-18", shift: null, date: day("2026-11-18") });
  });
});
