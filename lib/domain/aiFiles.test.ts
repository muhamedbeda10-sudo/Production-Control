import { describe, expect, it } from "vitest";
import { cleanFileName, fileLinkKind, isAttachmentNote, sheetNamesOf } from "./aiFiles";

describe("what is left of the assistant's files", () => {
  it("keeps a file's name without its path or control characters", () => {
    expect(cleanFileName("C:\\Users\\a\\plan\u0001 Oct.xlsx")).toBe("plan Oct.xlsx");
    expect(cleanFileName("")).toBe("file");
  });
  it("recognises an older chat's file note and file links, and nothing else", () => {
    expect(isAttachmentNote("<attached_files>\n#1 plan.xlsx")).toBe(true);
    expect(isAttachmentNote("How many orders?")).toBe(false);
    expect(fileLinkKind("/api/ai/files/12")).toBe("download");
    expect(fileLinkKind("/api/ai/files/12/pdf")).toBe("pdf");
    expect(fileLinkKind("/ai/print/3")).toBe("pdf");
    expect(fileLinkKind("/tracker")).toBeNull();
  });
  it("names sheets as Excel takes them, each one different", () => {
    expect(sheetNamesOf(["Plan", "plan", "a/b"])).toEqual(["Plan", "plan 2", "a b"]);
  });
});
