import { describe, expect, it } from "vitest";
import { AI_FILE_MAX_CHARS, chatFileKind, chatFileName, fileOfPlaceholder, filePlaceholder, sheetsText } from "./chatFiles";

// ADR 0075: a file sent to the assistant with a question is read for what its bytes are, kept, and named in the kept
// chat in its place.

const bytes = (s: string) => new TextEncoder().encode(s);

describe("chatFileKind", () => {
  it("knows a PDF by its bytes whatever its name, a workbook by its zip and name, a CSV as text", () => {
    expect(chatFileKind("drawing.bin", bytes("%PDF-1.7 …"))).toBe("pdf");
    expect(chatFileKind("parts.xlsx", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1]))).toBe("excel");
    expect(chatFileKind("parts.csv", bytes("a,b\n1,2\n"))).toBe("csv");
  });
  it("turns away a renamed program, a zip that is not named .xlsx and a binary CSV", () => {
    expect(chatFileKind("parts.pdf", bytes("MZ\u0090"))).toBeNull();
    expect(chatFileKind("parts.zip", new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBeNull();
    expect(chatFileKind("parts.csv", new Uint8Array([0x61, 0x00, 0x62]))).toBeNull();
    expect(chatFileKind("parts.xls", bytes("x"))).toBeNull();
  });
});

describe("the file's name and its place in the kept chat", () => {
  it("keeps the last part of a path, no control characters or brackets", () => {
    expect(chatFileName("C:\\x\\y]z.pdf")).toBe("yz.pdf");
    expect(chatFileName("a\u0007b.csv")).toBe("ab.csv");
    expect(chatFileName("/")).toBe("file");
  });
  it("reads back what it wrote, and nothing else", () => {
    expect(fileOfPlaceholder(filePlaceholder(12, "12011 Design.pdf"))).toEqual({ id: 12, name: "12011 Design.pdf" });
    expect(fileOfPlaceholder("[photo sent with this question: file #3]")).toBeUndefined();
    expect(fileOfPlaceholder("hello")).toBeUndefined();
  });
});

describe("sheetsText", () => {
  it("names each sheet, numbers its rows as the sheet does, quotes a cell that needs it and drops empty rows", () => {
    const text = sheetsText([{ name: "Parts", rows: [["part", "thk", ""], ["", "", ""], ['Base, 3"', "3", ""]] }, { name: "B", rows: [["x"]] }]);
    expect(text).toBe('## Sheet "Parts"\n1: part,thk\n3: "Base, 3""",3\n## Sheet "B"\n1: x');
  });
  it("is cut with a note past the characters the model reads", () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => [`part ${i}`, "x".repeat(10)]);
    const text = sheetsText([{ name: "S", rows }]);
    expect(text.length).toBeLessThan(AI_FILE_MAX_CHARS + 300);
    expect(text).toMatch(/the file is longer/);
  });
});
