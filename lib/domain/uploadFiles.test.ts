import { describe, expect, it } from "vitest";
import { sniffImage, uploadExt } from "./uploadFiles";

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

describe("sniffImage — a photo is what its bytes say", () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(40).fill(0)]);
  const text = (s: string) => new TextEncoder().encode(s);
  const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  const PDF = text("%PDF-1.7\n...");

  it("reads only images as images", () => {
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
    expect(sniffImage(text("GIF89a"))).toBe("image/gif");
    expect(sniffImage(PDF)).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});
