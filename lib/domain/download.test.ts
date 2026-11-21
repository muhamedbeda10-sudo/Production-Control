import { describe, expect, it } from "vitest";
import { contentDisposition } from "./download";

describe("a stored file's download headers", () => {
  it("names the file for every browser — its own name encoded, a plain one beside it", () => {
    expect(contentDisposition("تقرير (1) \"final\".xlsx")).toBe(
      "attachment; filename=\"_____ (1) _final_.xlsx\"; filename*=UTF-8''%D8%AA%D9%82%D8%B1%D9%8A%D8%B1%20%281%29%20%22final%22.xlsx",
    );
    expect(contentDisposition("a.jpg", true)).toBe("inline; filename=\"a.jpg\"; filename*=UTF-8''a.jpg");
  });

});
