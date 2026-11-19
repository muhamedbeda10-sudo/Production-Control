import { describe, expect, it } from "vitest";
import { UPLOAD_ACCEPT, MAX_UPLOAD_BYTES, uploadAllowed, uploadExt, uploadProblem } from "./uploadFiles";

describe("uploadExt", () => {
  it("reads the last extension, lower-cased", () => {
    expect(uploadExt("Plan.Week 3.XLSX")).toBe(".xlsx");
    expect(uploadExt("image.png")).toBe(".png");
  });
  it("finds none on a bare or dot-first name", () => {
    expect(uploadExt("README")).toBe("");
    expect(uploadExt(".png")).toBe("");
    expect(uploadExt("folder.d/readme")).toBe("");
  });
});

describe("uploadAllowed", () => {
  it("takes images and the office documents", () => {
    for (const n of ["a.png", "a.JPG", "a.jpeg", "a.gif", "a.webp", "a.bmp", "a.pdf", "a.xls", "a.xlsx", "a.csv", "a.doc", "a.docx"]) expect(uploadAllowed(n)).toBe(true);
  });
  it("turns away everything else", () => {
    for (const n of ["a.exe", "a.zip", "a.svg", "a.html", "a.png.exe", "noext", "a.heic"]) expect(uploadAllowed(n)).toBe(false);
  });
  it("offers in the picker exactly what it takes", () => {
    for (const ext of UPLOAD_ACCEPT.split(",")) expect(uploadAllowed(`x${ext}`)).toBe(true);
  });
});

describe("uploadProblem", () => {
  it("passes a file there is room for", () => {
    expect(uploadProblem({ name: "sheet.xlsx", size: 1000 })).toBeNull();
    expect(uploadProblem({ name: "scan.pdf", size: MAX_UPLOAD_BYTES }, { have: 5, max: 6 })).toBeNull();
  });
  it("says when the message is full, the type is not taken, or the file is too big", () => {
    expect(uploadProblem({ name: "a.png", size: 1 }, { have: 6, max: 6 })).toBe("Max 6 files per message.");
    expect(uploadProblem({ name: "a.zip", size: 1 })).toMatch(/only images, PDF, Excel, Word and CSV/);
    expect(uploadProblem({ name: "a.pdf", size: MAX_UPLOAD_BYTES + 1 }, { have: 0, max: 6 })).toBe('"a.pdf" is larger than 10 MB.');
  });
});
