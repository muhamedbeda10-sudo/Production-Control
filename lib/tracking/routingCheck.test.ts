import { describe, expect, it } from "vitest";
import { DEFAULT_ROUTING, routingOf } from "@/lib/domain/rules/routing";
import { offRouteOf } from "./routingCheck";

const R = routingOf(DEFAULT_ROUTING);
const row = { line: "MB", part: "BODY", partsNo: "1", stage: "Cutting", machine: "GF" };

describe("offRouteOf (#762)", () => {
  it("reads the paper's Parts # and judges each part", () => {
    expect(offRouteOf(R, row)).toMatch(/BODY #1/);
    expect(offRouteOf(R, { ...row, partsNo: "3-5" })).toBeNull();
  });
  it("judges nothing when the line is not known or the Parts # unreadable", () => {
    expect(offRouteOf(R, { ...row, line: null })).toBeNull();
    expect(offRouteOf(R, { ...row, partsNo: "1x" })).toBeNull();
  });
});
