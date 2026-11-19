import { describe, expect, it } from "vitest";
import { moBase, sameOrder, sameOrderAs } from "./materialParent";

describe("moBase", () => {
  it("drops the release", () => {
    expect(moBase("pf01/mo/46223-002")).toBe("PF01/MO/46223");
    expect(moBase("SF01/MO/20433")).toBe("SF01/MO/20433");
  });
});

describe("sameOrder", () => {
  it("matches the MO, or a release under the order's base", () => {
    expect(sameOrder("PF01/MO/46221-003", "pf01/mo/46221-003")).toBe(true);
    expect(sameOrder("PF01/MO/46221", "PF01/MO/46221-003")).toBe(true);
    expect(sameOrder("PF01/MO/46221-003", "PF01/MO/46221")).toBe(false);
    expect(sameOrder("PF01/MO/46221-002", "PF01/MO/46221-003")).toBe(false);
    expect(sameOrder("", "PF01/MO/46221")).toBe(false);
  });
});

describe("sameOrderAs", () => {
  it("matches a set of orders at once, as sameOrder does one by one", () => {
    const of = sameOrderAs(["PF01/MO/46221-003", "pf01/mo/9"]);
    expect(of("PF01/MO/46221-003")).toBe(true);
    expect(of("PF01/MO/46221")).toBe(true);
    expect(of("PF01/MO/9")).toBe(true);
    expect(of("PF01/MO/46221-002")).toBe(false);
    expect(of("")).toBe(false);
  });
});
