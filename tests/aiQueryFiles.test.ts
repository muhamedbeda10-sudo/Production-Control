import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

// query_database over an attached sheet: the file is a table of the query
// (lib/domain/fileTable.ts), read whole on the server — the person's own
// file, of this chat or the chat a background job was queued from.

const h = vi.hoisted(() => ({ prisma: { aiFile: { findUnique: vi.fn() } }, query: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/ai/reader", () => ({ runAiQuery: h.query }));
vi.mock("@/lib/server/aiClosedTables", () => ({ aiClosedTables: () => ["ShiftEntry"], closedTableText: (t: string) => `${t} is closed.` }));

import type { User } from "@prisma/client";
import { queryDatabase } from "@/lib/server/ai/tools/sql";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const user = { id: 7, name: "Sara" } as User;
const ctx: ToolCtx = { user, hidden: new Set(), now: new Date("2026-11-13T08:00:00Z"), todayISO: "2026-11-13", conversationId: 3, automationId: null };

function workbook(rows: unknown[][], sheet = "MOs") {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Summary"]]), "Cover");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  return { id: 102, userId: 7, conversationId: 3, name: "mos.xlsx", kind: "excel", data: new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" })) };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.query.mockResolvedValue({ ok: true, text: '{"columns":["n"],"rows":[[2]]}', rows: 1 });
  h.prisma.aiFile.findUnique.mockResolvedValue(workbook([["Plan of November"], ["SOI", "Qty"], ["S-1", 4], ["S-2", 9]]));
});

describe("query_database over an attached sheet", () => {
  it("reads the sheet named, under the header row given, and says what the table holds", async () => {
    const sql = `SELECT count(*) AS n FROM "file_102"`;
    const r = await queryDatabase.run({ purpose: "Rows", sql, files: [{ file: 102, sheet: "mos", headerRow: 2 }] }, ctx);
    expect(r).toEqual({ ok: true, text: '{"columns":["n"],"rows":[[2]]}\nAttached sheets read: "file_102" (2 rows): "sheet_row", "SOI", "Qty".' });
    expect(h.query.mock.calls[0]).toEqual([sql, [{ name: "file_102", columns: ["SOI", "Qty"], rows: [["S-1", "4"], ["S-2", "9"]], sheetRows: [3, 4] }]]);
  });

  it("runs as before with no file, and keeps a closed table closed with one", async () => {
    await queryDatabase.run({ purpose: "x", sql: "SELECT 1" }, ctx);
    expect(h.query.mock.calls[0]).toEqual(["SELECT 1", []]);
    expect(await queryDatabase.run({ purpose: "x", sql: `SELECT * FROM "ShiftEntry" JOIN "file_102" ON true`, files: [{ file: 102 }] }, ctx)).toMatchObject({ ok: false, text: expect.stringContaining("closed") });
  });

  it("refuses a sheet it has not, a file of another chat, and a file outside a chat — a job queued from the chat reads it", async () => {
    expect(await queryDatabase.run({ purpose: "x", sql: "SELECT 1", files: [{ file: 102, sheet: "Nope" }] }, ctx)).toEqual({ ok: false, text: expect.stringContaining('has no sheet "Nope" — it has: Cover, MOs') });
    expect(await queryDatabase.run({ purpose: "x", sql: "SELECT 1", files: [{ file: 102 }] }, { ...ctx, conversationId: 4 })).toEqual({ ok: false, text: expect.stringContaining("No file #102") });
    expect(await queryDatabase.run({ purpose: "x", sql: "SELECT 1", files: [{ file: 102 }] }, { ...ctx, conversationId: null })).toEqual({ ok: false, text: "Files are read only in the chat they were attached in." });
    h.query.mockClear();
    expect(await queryDatabase.run({ purpose: "x", sql: "SELECT 1", files: [{ file: 102, sheet: "MOs", headerRow: 2 }] }, { ...ctx, conversationId: null, jobId: 9, filesChatId: 3 })).toMatchObject({ ok: true });
    expect(h.query.mock.calls[0][1][0].rows).toHaveLength(2);
  });
});
