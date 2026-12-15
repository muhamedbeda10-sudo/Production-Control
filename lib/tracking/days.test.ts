import { describe, expect, it } from "vitest";
import { shownText } from "./days";

describe("report cells", () => {
  it("a sheet link shows its text, a plan done cell its bare number", () => {
    expect(shownText('=HYPERLINK("#gid=900119&range=B4:L76","21 units + 54 pcs")')).toBe("21 units + 54 pcs");
    expect(shownText('=HYPERLINK("#gid=900118&range=B3991:L3991",2000)')).toBe("2,000");
    expect(shownText('=HYPERLINK("#gid=900119&range=B4:L5","say ""hi""")')).toBe('say "hi"');
    expect(shownText('=HYPERLINK("#gid=1&range=B4:L5","x")')).toBe("x");
  });

  it("numbers read as the sheet shows them", () => {
    expect(shownText(12000)).toBe("12,000");
    expect(shownText(0.6704)).toBe("67%");
    expect(shownText("")).toBe("");
    expect(shownText(true)).toBe("✔");
    expect(shownText(908513006)).toBe("908513006");
  });
});
