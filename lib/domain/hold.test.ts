import { describe, expect, it } from "vitest";
import { allHeldRefusal, groupHoldRefusal, groupHoldWords, heldNote, heldOrders, holdLabel, holdRefusal, holdView, isOnHold } from "./hold";

describe("hold", () => {
  it("is on hold exactly when holdAt is set", () => {
    expect(isOnHold({ holdAt: null })).toBe(false);
    expect(isOnHold({ holdAt: new Date("2026-09-16T08:00:00Z") })).toBe(true);
    expect(isOnHold({ holdAt: "2026-09-16T08:00:00Z" })).toBe(true);
  });

  it("carries the reason, who and since only while on hold", () => {
    const on = holdView({ holdAt: "2026-09-16T08:00:00Z", holdNote: "  waiting for CRC  ", holdBy: "Beda" });
    expect(on).toEqual({ onHold: true, holdNote: "waiting for CRC", holdSinceISO: "2026-09-16", holdBy: "Beda" });
    // a stale note on a released order says nothing
    const off = holdView({ holdAt: null, holdNote: "old reason", holdBy: "Beda" });
    expect(off).toEqual({ onHold: false, holdNote: null, holdSinceISO: null, holdBy: null });
  });

  it("labels the hold in one line", () => {
    expect(holdLabel(holdView({ holdAt: "2026-09-16T08:00:00Z", holdNote: "waiting for CRC", holdBy: "Beda" }))).toBe("On hold — waiting for CRC (Beda, since 2026-09-16)");
    expect(holdLabel(holdView({ holdAt: "2026-09-16T08:00:00Z", holdNote: "", holdBy: null }))).toBe("On hold (since 2026-09-16)");
    expect(holdLabel(holdView({ holdAt: null, holdNote: null, holdBy: null }))).toBe("");
  });
});

describe("nothing is recorded on an order on hold", () => {
  it("refuses it in one sentence, the same everywhere", () => {
    expect(holdRefusal("SF01/MO/12")).toBe("SF01/MO/12 is on hold — release it on the Plan Tracker first.");
    expect(allHeldRefusal("12011E16M13")).toBe("Every order of 12011E16M13 is on hold — release one on the Plan Tracker first.");
  });

  it("refuses a merged row only when every one of its orders is on hold", () => {
    expect(groupHoldRefusal("B", ["M1", "M2"], ["M1"])).toBeNull();
    expect(groupHoldRefusal("B", ["M1", "M2"], ["M1", "M2"])).toBe("Every order of B is on hold — release one on the Plan Tracker first.");
    expect(groupHoldRefusal("B", ["M1"], ["M1"])).toBe("M1 is on hold — release it on the Plan Tracker first.");
    expect(groupHoldRefusal("B", [], [])).toBeNull();
  });

  it("tells a merged row's cells how many of its orders take no part", () => {
    expect(groupHoldWords(0, 3)).toBe("");
    expect(groupHoldWords(1, 3)).toBe("1 on hold takes no part");
    expect(groupHoldWords(2, 3)).toBe("2 on hold take no part");
    expect(groupHoldWords(3, 3)).toBe("every MO is on hold: nothing is recorded on them until one is released");
  });

  it("says which orders a spread left out, after its refusal", () => {
    expect(heldNote([])).toBe("");
    expect(heldNote(["M1"])).toBe(" M1 is on hold and is left as it is.");
    expect(heldNote(["M1", "M2"])).toBe(" 2 orders on hold are left as they are (M1, M2).");
    expect(heldNote(["M1", "M2", "M3", "M4", "M5"])).toBe(" 5 orders on hold are left as they are (M1, M2, M3, M4 …).");
  });
});

describe("heldOrders — the strip a worklist names them in", () => {
  it("lists the open orders on hold by MO, with their rating", () => {
    const at = new Date("2026-10-10T08:00:00Z");
    const o = (mo: string, over: Partial<{ status: string; holdAt: Date | null }> = {}) => ({ mo, bom: `B-${mo}`, status: "open", holdAt: at, holdNote: "waiting for the client", holdBy: "Sara", kva: "1000 kVA", rating: "11 kV", ...over });
    const held = heldOrders([o("M3"), o("M1"), o("M2", { holdAt: null }), o("M4", { status: "closed" })]);
    expect(held.map((h) => h.mo)).toEqual(["M1", "M3"]);
    expect(held[0]).toMatchObject({ bom: "B-M1", description: "1000 kVA · 11 kV", hold: { onHold: true, holdNote: "waiting for the client", holdSinceISO: "2026-10-10" } });
  });
});
