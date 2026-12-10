import { describe, expect, it } from "vitest";
import { fgLine, moLines, paperRowLine } from "@/lib/tracking/paperLine";
import type { TrackInputs } from "@/lib/tracking/engine";

// The line a row under review is on, for the recording right (#271): its MO's plan first — so an FG typed over in the
// review cannot move it — else an FG named for a line, else unknown.

const row = (n: number, at: number, mo: string) => Object.assign(Array(n).fill(""), { [at]: mo });
const plans = { TX: [row(10, 7, "MO"), row(10, 7, "PF01/MO/48034-001")], LV: [row(8, 5, "PF01/MO/51000-002")], MB: [row(8, 5, "51200-001")] } as unknown as TrackInputs["plans"];
const mos = moLines({ plans });

describe("paperRowLine", () => {
  it("reads the line off the MO's plan however the MO is typed, whatever the FG says", () => {
    expect(paperRowLine({ mo: "48034-001", fg: "FG-LV-X" }, mos)).toBe("TR");
    expect(paperRowLine({ mo: "PF01/MO/51000-002", fg: "FG-12007" }, mos)).toBe("LV");
    expect(paperRowLine({ mo: "51200-001", fg: "" }, mos)).toBe("LV");          // the meter boxes show under LV until #252
  });
  it("else the FG named for a line, else unknown", () => {
    expect(paperRowLine({ mo: "", fg: "FG-SUSA-1" }, mos)).toBe("LV");
    expect(paperRowLine({ mo: "99999-001", fg: "FG-12007" }, mos)).toBe("TR");
    expect(paperRowLine({ mo: "", fg: "" }, mos)).toBeNull();
    expect(paperRowLine({ mo: "", fg: "STD-PART" }, mos)).toBeNull();
  });
});

describe("fgLine", () => {
  it("names the line of an FG named for one", () => {
    expect([fgLine("FG-LV-B-DMB-000002"), fgLine("fg-susa-1"), fgLine("FG-12007"), fgLine("STD-1"), fgLine("")]).toEqual(["LV", "LV", "TR", null, null]);
  });
});
