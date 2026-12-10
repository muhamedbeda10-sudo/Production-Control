import { describe, expect, it } from "vitest";
import { mirrorFgCode, sameProduct } from "./closeoutMirror";

describe("mirrorFgCode", () => {
  it("copies the prior row's code as it is when it is of the closing's BOM", () => {
    expect(mirrorFgCode("fb-051-12011e16m13", "TC", "12011E16M13")).toEqual({ fgCode: "FB-051-12011E16M13", guessed: false });
    expect(mirrorFgCode("fb-051-12011e16m13", "TC", "")).toEqual({ fgCode: "FB-051-12011E16M13", guessed: false });
    expect(mirrorFgCode("tc-special", "TC", "12011E16M13")).toEqual({ fgCode: "TC-SPECIAL", guessed: false });
  });
  it("composes the closing's own BOM over a prior row of another BOM — the SOI holds several", () => {
    expect(mirrorFgCode("fb-051-12011e12m12", "TC", "12011E16M13")).toEqual({ fgCode: "FB-051-12011E16M13", guessed: true });
    // a part without a code keeps the prior's rather than nothing
    expect(mirrorFgCode("mb-x-12011e12m12", "MB", "12011E16M13")).toEqual({ fgCode: "MB-X-12011E12M12", guessed: false });
  });
  it("composes part + BOM and says it guessed when there is no prior row", () => {
    expect(mirrorFgCode(null, "TN", "14003e11m11")).toEqual({ fgCode: "FB-022-14003E11M11", guessed: true });
    expect(mirrorFgCode("  ", "CF", "14003E11M11")).toEqual({ fgCode: "FB-058-14003E11M11", guessed: true });
  });
  it("leaves it empty for a part without a code", () => {
    expect(mirrorFgCode(null, "MB", "14003E11M11")).toEqual({ fgCode: "", guessed: true });
    expect(mirrorFgCode(null, "TN", "")).toEqual({ fgCode: "", guessed: true });
  });
});

describe("sameProduct", () => {
  it("folds the sheet's names and the abbreviations together", () => {
    expect(sameProduct("Top Cover", "TC")).toBe(true);
    expect(sameProduct("top-cover", "Top Cover")).toBe(true);
    expect(sameProduct("Tank", "Top Cover")).toBe(false);
  });
});
