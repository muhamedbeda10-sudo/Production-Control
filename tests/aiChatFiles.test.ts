import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";

// ADR 0075: a PDF, a workbook or a CSV sent with a question is kept as the chat's file and goes to the model as a
// document with that question only (a PDF as it is, a workbook as its sheets' text); the kept chat names it instead.

const h = vi.hoisted(() => ({ created: [] as { data: Record<string, unknown> }[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { aiFile: { create: async (a: { data: Record<string, unknown> }) => { h.created.push(a); return { id: 41 }; } } } }));

import { keepTurnFile, NOT_A_FILE } from "@/lib/server/ai/chatFiles";

const user = { id: 3 };

describe("keepTurnFile", () => {
  it("keeps a PDF as it is and sends it to the model as a PDF document", async () => {
    const pdf = Buffer.from("%PDF-1.7\n…");
    const f = await keepTurnFile(user, 9, "C:\\drawings\\12011 Design.pdf", pdf);
    expect(f).toMatchObject({ fileId: 41, name: "12011 Design.pdf", kind: "pdf", block: { type: "document", title: "12011 Design.pdf", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") } } });
    expect(h.created.at(-1)!.data).toMatchObject({ userId: 3, conversationId: 9, kind: "pdf", type: "application/pdf", size: pdf.length });
  });
  it("sends a workbook's sheets as text, row numbers as the sheet's", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Cut parts");
    ws.getCell("A1").value = "part_name";
    ws.getCell("B1").value = "thk_mm";
    ws.getCell("A3").value = "Tank base";
    ws.getCell("B3").value = 3;
    const bytes = Buffer.from(await wb.xlsx.writeBuffer());
    const f = await keepTurnFile(user, 9, "parts.xlsx", bytes);
    expect(f).toMatchObject({ kind: "excel", block: { source: { type: "text", media_type: "text/plain", data: '## Sheet "Cut parts"\n1: part_name,thk_mm\n3: Tank base,3' } } });
  });
  it("reads a CSV, its byte-order mark dropped", async () => {
    const f = await keepTurnFile(user, 9, "parts.csv", Buffer.from("\uFEFFa,b\n1,2\n"));
    expect(f).toMatchObject({ kind: "csv", block: { source: { data: '## Sheet "CSV"\n1: a,b\n2: 1,2' } } });
  });
  it("turns away a file the assistant does not read, keeping nothing", async () => {
    const n = h.created.length;
    expect(await keepTurnFile(user, 9, "x.exe", Buffer.from("MZ"))).toEqual({ error: NOT_A_FILE });
    expect(await keepTurnFile(user, 9, "x.xlsx", Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]))).toMatchObject({ error: expect.any(String) });
    expect(h.created.length).toBe(n);
  });
});

describe("the kept chat", () => {
  it("names each photo and each file in place of its bytes, in the order they were sent", async () => {
    vi.doMock("@/lib/server/ai/agent", () => ({ ask: vi.fn(), questionMessages: vi.fn() }));
    vi.doMock("@/lib/server/auth", () => ({ hiddenTabsOf: () => new Set() }));
    vi.doMock("@/lib/server/ai/access", () => ({}));
    vi.doMock("@/lib/server/ai/actions", () => ({}));
    vi.doMock("@/lib/server/ai/tools", () => ({}));
    vi.doMock("@/lib/server/ai/chatReservation", () => ({}));
    vi.doMock("@/lib/server/line", () => ({}));
    const { withoutImages } = await import("@/lib/server/ai/turn");
    const msgs = [{ role: "user", content: [
      { type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: "x" } },
      { type: "document" as const, title: "a.pdf", source: { type: "base64" as const, media_type: "application/pdf" as const, data: "y" } },
      { type: "text" as const, text: "q" },
    ] }];
    const kept = withoutImages(msgs, [{ fileId: 5, mediaType: "image/png", base64: "x" }], [{ fileId: 6, name: "a.pdf", kind: "pdf", block: msgs[0].content[1] as never }]);
    expect(kept[0].content).toEqual([
      { type: "text", text: "[photo sent with this question: file #5]" },
      { type: "text", text: "[file sent with this question: file #6 a.pdf]" },
      { type: "text", text: "q" },
    ]);
  });
});
