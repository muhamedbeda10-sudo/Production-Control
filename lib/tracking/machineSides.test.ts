import { describe, expect, it } from "vitest";
import { machineSides, outsideSum } from "./rowPlaces";

type Row = Parameters<typeof machineSides>[0][number];
const row = (x: object) => ({ machine: "Punch 9", qty: 10, partsNo: "", part: "", note: "", voided: null, ...x }) as unknown as Row;

describe("machineSides (R019)", () => {
  it("sums a machine's work on and off the plan, a voided row left out", () => {
    const got = machineSides([row({ went: { outside: 4 } }), row({ machine: "PUNCH 9", extra: "Samples", qty: 3 }), row({ voided: "Twice", extra: "Samples", qty: 99 })]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ on: 6, beyond: 4, other: { pieces: 3, sheets: 0 } });
    expect(outsideSum(got[0])).toBe(7);
  });
  it("leaves out a machine whose work is all on the plan", () => expect(machineSides([row({ went: { outside: 0 } })])).toEqual([]));
});
