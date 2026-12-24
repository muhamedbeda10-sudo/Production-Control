import { describe, expect, it } from "vitest";
import { checkTableLook } from "./tableLook";
import { progressTone } from "./tone";

describe("ADR 0115 + 0137: a table's look, set through the API (ADR 0137)", () => {
  it("takes what a table keeps, the rest at its own", () => {
    expect(checkTableLook("table", { sort: [{ id: "due", desc: false }], hidden: { why: true } })).toEqual({ ok: true, value: { sort: [{ id: "due", desc: false }], filters: {}, hidden: { why: true }, order: [], widths: {}, page: 1 } });
    expect(checkTableLook("views", [{ name: "Late", state: {} }]).ok).toBe(true);
  });
  it("refuses what no table reads", () => {
    for (const bad of ["not JSON", { sorting: [] }, { sort: [{ id: "due" }] }, { widths: { mo: 2 } }, { filters: { mo: null } }, { filters: { mo: "late" } }]) expect(checkTableLook("table", bad).ok).toBe(false);
    expect(checkTableLook("views", [{ name: "A", state: {} }, { name: "a", state: {} }]).ok).toBe(false);
  });
});

it("a meter's tone: red under half, green when whole", () => {
  expect([progressTone(0.4), progressTone(0.7), progressTone(1), progressTone(null)]).toEqual(["bad", "warn", "ok", ""]);
});
