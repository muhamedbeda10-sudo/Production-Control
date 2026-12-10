import { describe, expect, it } from "vitest";
import { mapPool, pdfPages } from "./aiReads";

const pdf = (body: string) => new TextEncoder().encode(`%PDF-1.4\n${body}\n%%EOF`);

describe("a read's limits", () => {
  it("counts a PDF's pages by its page objects, not the page tree", () => {
    expect(pdfPages(pdf("1 0 obj << /Type /Pages /Kids [2 0 R 3 0 R] /Count 2 >> endobj 2 0 obj << /Type /Page >> endobj 3 0 obj <</Type/Page/Parent 1 0 R>> endobj"))).toBe(2);
    // pages packed in a compressed object stream cannot be counted: the read goes on, the total cap still applies to the rest
    expect(pdfPages(pdf("1 0 obj << /Type /ObjStm /Length 9 >> stream\nxxxxxxxxx\nendstream endobj"))).toBeNull();
  });
  it("runs at most the limit at a time and keeps the items' order", async () => {
    let running = 0;
    let most = 0;
    const out = await mapPool([30, 10, 20, 5, 15, 1], 4, async (ms, i) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      return i;
    });
    expect(out).toEqual([0, 1, 2, 3, 4, 5]);
    expect(most).toBe(4);
    expect(await mapPool([], 4, async () => 1)).toEqual([]);
  });
});
