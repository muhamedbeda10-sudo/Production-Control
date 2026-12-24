import { describe, expect, it } from "vitest";
import { serialOf } from "@/lib/domain/dates";
import { blankTyped, dayOfPaste, typedEmpty, typedOfPaste } from "./logTyping";

describe("ADR 0118: rows typed on the Log (#941)", () => {
  it("reads a paste in the Log's column order", () => {
    const rows = typedOfPaste("Day\tCutting\tHegstar\tTX-14003\tTank\t7\t12\tPF01/MO/47920\n\n", "2026-12-16", 5);
    expect(rows).toEqual([{ key: 5, date: "2026-12-16", shift: "Day", stage: "Cutting", machine: "Hegstar", fg: "TX-14003", bom: "", part: "Tank", partsNo: "7", qty: 12, mo: "PF01/MO/47920" }]);
  });
  it("reads a BoM in a paste with no heads as a BoM, never as an FG (#1298)", () => {
    expect(typedOfPaste("Day\tCutting\tHegstar\t44003E19M13\tTank\t7\t12", "2026-12-16", 1)[0]).toMatchObject({ fg: "", bom: "44003E19M13" });
    expect(typedOfPaste("Day\tCutting\tHegstar\tfg-lv-1\tTank\t7\t12", "2026-12-16", 1)[0]).toMatchObject({ fg: "fg-lv-1", bom: "" });
  });
  it("reads a paste by its heads", () => {
    const rows = typedOfPaste("Qty\tStage\tBOM\tParts #\n1,200\tWelding\t44003E19M13\t3-5", "2026-12-16", 1);
    expect(rows[0]).toMatchObject({ qty: 1200, stage: "Welding", bom: "44003E19M13", partsNo: "3-5", date: "2026-12-16" });
  });
  it("a new row keeps the row before's shift, stage and machine, and counts as empty until typed in", () => {
    const r = blankTyped(2, "2026-12-16", { shift: "Night", stage: "Bending", machine: "Press 1" });
    expect(r).toMatchObject({ shift: "Night", stage: "Bending", machine: "Press 1", qty: null });
    expect(typedEmpty(r)).toBe(true);
    expect(typedEmpty({ ...r, qty: 4 })).toBe(false);
  });
  it("reads a pasted day as Excel copies it, and keeps any other text for the review to refuse", () => {
    expect(dayOfPaste("2026-12-15")).toBe("2026-12-15");
    expect(dayOfPaste("15/12/2026")).toBe("2026-12-15");
    expect(dayOfPaste("5-12-26")).toBe("2026-12-05");
    expect(dayOfPaste(String(serialOf("2026-12-14")))).toBe("2026-12-14");
    expect(dayOfPaste("31/02/2026")).toBe("31/02/2026");
    expect(dayOfPaste("Mon")).toBe("Mon");
  });
});
