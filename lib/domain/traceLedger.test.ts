import { describe, expect, it } from "vitest";
import { ledgerKindOf, ledgerOrdered } from "./traceLedger";

describe("Trace's Ledger order (#1156)", () => {
  it("reads a Trace line's kind", () => {
    expect(["paper", "named", "opening", "parts", "carried", "extra"].map(ledgerKindOf)).toEqual(["paper", "paper", "noPaper", "noPaper", "noPaper", "extra"]);
  });
  it("puts the papers first, newest first, then the lines no paper made, then extra work", () => {
    const rows = [
      { id: 1, kind: "noPaper" as const, dateISO: "" },
      { id: 2, kind: "paper" as const, dateISO: "2026-12-12", shift: "Day" },
      { id: 3, kind: "extra" as const, dateISO: "2026-12-13" },
      { id: 4, kind: "paper" as const, dateISO: "2026-12-16", shift: "Day" },
      { id: 5, kind: "paper" as const, dateISO: "2026-12-16", shift: "Night" },
    ];
    expect(ledgerOrdered(rows).map((r) => r.id)).toEqual([5, 4, 2, 1, 3]);
  });
});
