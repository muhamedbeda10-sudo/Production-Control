import { describe, expect, it } from "vitest";
import { machineToLookAt, standing } from "./dayGlance";
import type { DayMachine } from "./dayMachines";

const machine = (key: string, x: Partial<DayMachine> = {}) => ({ key, machine: key, station: null, usual: 100, diff: 0, state: "usual", stood: 0, days: [{ day: "2026-01-01", pieces: 100, far: null }], ...x }) as unknown as DayMachine;

describe("the machines on Today's cards", () => {
  it("looks at the first one that asks, never a station or one with no usual day", () => {
    expect(machineToLookAt([machine("s", { state: "little", station: { stage: "Welding", line: "TR" } }), machine("n", { state: "over", usual: null }), machine("a", { state: "stood" })])?.key).toBe("a");
    expect(machineToLookAt([machine("a", { diff: 0.1 }), machine("b", { diff: -0.4 })])?.key).toBe("b");
    expect(machineToLookAt([])).toBeNull();
  });
  it("sums the hours of every machine that stood", () => expect(standing([machine("a", { stood: 2 }), machine("b", { stood: 5.5 }), machine("c")])).toMatchObject({ hours: 7.5, machines: [{ key: "b" }, { key: "a" }] }));
});
