import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

// GET /api/ai/files/[id]/pdf — a sheet of the person's own as a PDF report,
// to the people who may open the sheet itself and no one else, as a download
// — against a stubbed database and session; the PDF is really drawn.

const h = vi.hoisted(() => ({ user: null as { id: number } | null, findUnique: vi.fn(), carried: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { aiFile: { findUnique: h.findUnique }, aiInboxItem: { findFirst: h.carried } } }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: async () => h.user }));

import { GET } from "@/app/api/ai/files/[id]/pdf/route";

const get = (id: string) => GET(new Request(`http://x/api/ai/files/${id}/pdf`), { params: Promise.resolve({ id }) });

function workbook(): Uint8Array {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["MO", "Item", "Qty"], ["WH/MO/1", "خزان (لحام)", 12], ["WH/MO/2", "Top Cover", 3], ["Total", "", 15]]), "Waiting");
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { id: 1 };
  h.findUnique.mockResolvedValue(null);
  h.carried.mockResolvedValue(null);
});

describe("a sheet as a PDF report", () => {
  it("is drawn for the person whose sheet it is, and downloads under the sheet's name", async () => {
    h.findUnique.mockResolvedValue({ userId: 1, name: "welding-waiting-items.xlsx", kind: "excel", data: workbook(), createdAt: new Date("2026-11-12T10:00:00Z") });
    const r = await get("12");
    expect(r.status).toBe(200);
    expect(Object.fromEntries(r.headers)).toMatchObject({
      "content-type": "application/pdf",
      "content-disposition": "attachment; filename=\"welding-waiting-items.pdf\"; filename*=UTF-8''welding-waiting-items.pdf",
      "x-content-type-options": "nosniff",
    });
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(5000);
  });

  it("is not there for anyone else, for a file that is not a sheet, or for no file", async () => {
    expect((await get("12")).status).toBe(404);
    h.user = null;
    expect((await get("12")).status).toBe(404);
    h.user = { id: 1 };
    for (const bad of ["0", "-3", "1.5", "abc"]) expect((await get(bad)).status).toBe(404);
    // another person's sheet: only when an inbox report of this person's carries it
    h.findUnique.mockResolvedValue({ userId: 2, name: "pack.xlsx", kind: "excel", data: workbook(), createdAt: new Date() });
    expect((await get("12")).status).toBe(404);
    h.carried.mockResolvedValue({ id: 5 });
    expect((await get("12")).status).toBe(200);
    // a photo or a PDF the person attached has no sheet to lay out
    h.findUnique.mockResolvedValue({ userId: 1, name: "scan.pdf", kind: "pdf", data: new TextEncoder().encode("%PDF-1.7"), createdAt: new Date() });
    expect((await get("13")).status).toBe(404);
  });
});
