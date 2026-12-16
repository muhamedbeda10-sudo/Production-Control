import { describe, expect, it } from "vitest";
import { contentDisposition, namedFileUrl, savedName } from "./download";

describe("a stored file's download headers", () => {
  it("names the file for every browser — its own name encoded, a plain one beside it", () => {
    expect(contentDisposition("تقرير (1) \"final\".xlsx")).toBe(
      "attachment; filename=\"_____ (1) _final_.xlsx\"; filename*=UTF-8''%D8%AA%D9%82%D8%B1%D9%8A%D8%B1%20%281%29%20%22final%22.xlsx",
    );
    expect(contentDisposition("a.jpg", true)).toBe("inline; filename=\"a.jpg\"; filename*=UTF-8''a.jpg");
  });

});

describe("savedName", () => {
  it("saves under the given name with the stored file's extension", () => {
    expect(savedName("MB painting rev 3.pdf", "ab12.pdf")).toBe("MB painting rev 3.pdf");
    expect(savedName("MB painting rev 3", "ab12.xlsx")).toBe("MB painting rev 3.xlsx");
    expect(savedName("x.html", "ab12.pdf")).toBe("x.html.pdf");
  });
  it("drops folders and keeps the stored name when none is given", () => {
    expect(savedName("../a/b\\c.pdf", "ab12.pdf")).toBe(".. a b c.pdf");
    expect(savedName(null, "ab12.pdf")).toBe("ab12.pdf");
    expect(savedName("  ", "ab12.pdf")).toBe("ab12.pdf");
  });
  it("builds the address", () => {
    expect(namedFileUrl("/uploads/papers/ab.pdf", "MB rev 3.pdf")).toBe("/uploads/papers/ab.pdf?as=MB%20rev%203.pdf");
  });
});
