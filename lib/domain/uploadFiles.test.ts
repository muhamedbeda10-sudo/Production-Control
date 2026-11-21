import { describe, expect, it } from "vitest";
import { UPLOAD_ACCEPT, UPLOAD_TYPES, MAX_UPLOAD_BYTES, cleanUploadName, contentProblem, sniffImage, sniffUpload, uploadAllowed, uploadExt, uploadProblem } from "./uploadFiles";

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

describe("sniffUpload — a file is what its bytes say", () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(40).fill(0)]);
  const text = (s: string) => new TextEncoder().encode(s);
  const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0);
  const PDF = text("%PDF-1.7\n...");
  const ZIP = bytes(0x50, 0x4b, 0x03, 0x04);
  const OLE = bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);

  it("takes each kind under its own name, with the server's type", () => {
    expect(sniffUpload("a.png", PNG)).toEqual({ ext: ".png", type: "image/png" });
    expect(sniffUpload("a.pdf", PDF)).toEqual({ ext: ".pdf", type: "application/pdf" });
    expect(sniffUpload("a.xlsx", ZIP)?.type).toBe(UPLOAD_TYPES[".xlsx"]);
    expect(sniffUpload("a.docx", ZIP)?.type).toBe(UPLOAD_TYPES[".docx"]);
    expect(sniffUpload("a.xls", OLE)?.type).toBe("application/vnd.ms-excel");
    expect(sniffUpload("a.doc", OLE)?.type).toBe("application/msword");
    expect(sniffUpload("a.csv", text("mo,qty\nMO1,3\n"))?.type).toBe("text/csv");
  });
  it("names a photo by what it is — a PNG called .jpg is kept as .png", () => {
    expect(sniffUpload("a.jpg", PNG)).toEqual({ ext: ".png", type: "image/png" });
    expect(sniffUpload("a.png", JPEG)).toEqual({ ext: ".jpg", type: "image/jpeg" });
  });
  it("turns away a file whose bytes are not its name's kind", () => {
    expect(sniffUpload("a.png", text("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffUpload("a.pdf", text("MZ\x90\x00 program"))).toBeNull();
    expect(sniffUpload("a.xlsx", PDF)).toBeNull();
    expect(sniffUpload("a.doc", ZIP)).toBeNull();
    expect(sniffUpload("a.csv", bytes(0x4d, 0x5a))).toBeNull(); // binary
    expect(sniffUpload("a.csv", text("<!DOCTYPE html><p>x"))).toBeNull();
    expect(sniffUpload("a.csv", text("\uFEFF  <script>x</script>"))).toBeNull();
    expect(sniffUpload("a.exe", PNG)).toBeNull();
    expect(sniffUpload("a.svg", text("<svg/>"))).toBeNull();
    expect(contentProblem("a.png", text("hello"))).toMatch(/not a real PNG/);
    expect(contentProblem("a.png", PNG)).toBeNull();
  });
  it("reads only images as images", () => {
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
    expect(sniffImage(text("GIF89a"))).toBe("image/gif");
    expect(sniffImage(PDF)).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});

describe("cleanUploadName", () => {
  it("keeps the name alone, without paths, control or direction-flip characters", () => {
    expect(cleanUploadName("C:\\Users\\x\\plan.xlsx")).toBe("plan.xlsx");
    expect(cleanUploadName("../../etc/passwd.csv")).toBe("passwd.csv");
    expect(cleanUploadName("photo\u202Egnp.pdf")).toBe("photognp.pdf");
    expect(cleanUploadName("a\u0000b\n.png")).toBe("ab.png");
    expect(cleanUploadName("   ")).toBe("file");
    expect(cleanUploadName("x".repeat(400) + ".pdf").length).toBe(160);
  });
});
