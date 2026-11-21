import { beforeEach, describe, expect, it, vi } from "vitest";

// query_database: one SELECT through the read-only login, its rows back as the
// login gave them — and a table of a screen hidden from the person never read.

const h = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/ai/reader", () => ({ runAiQuery: h.query }));
vi.mock("@/lib/server/aiClosedTables", () => ({ aiClosedTables: () => ["ShiftEntry"], closedTableText: (t: string) => `${t} is closed.` }));

import type { User } from "@prisma/client";
import { queryDatabase } from "@/lib/server/ai/tools/sql";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const user = { id: 7, name: "Sara" } as User;
const ctx: ToolCtx = { user, hidden: new Set(), now: new Date("2026-11-13T08:00:00Z"), todayISO: "2026-11-13", conversationId: 3 };

beforeEach(() => {
  vi.clearAllMocks();
  h.query.mockResolvedValue({ ok: true, text: '{"columns":["n"],"rows":[[2]]}', rows: 1 });
});

describe("query_database", () => {
  it("runs the SELECT through the read-only login and hands its rows back", async () => {
    expect(await queryDatabase.run({ purpose: "Rows", sql: "SELECT 1" }, ctx)).toEqual({ ok: true, text: '{"columns":["n"],"rows":[[2]]}' });
    expect(h.query).toHaveBeenCalledWith("SELECT 1");
  });

  it("hands the database's error back for the model to fix the query", async () => {
    h.query.mockResolvedValue({ ok: false, text: 'column "x" does not exist', rows: 0 });
    expect(await queryDatabase.run({ purpose: "x", sql: "SELECT x" }, ctx)).toEqual({ ok: false, text: 'column "x" does not exist' });
  });

  it("keeps a closed table closed, and never runs the query", async () => {
    expect(await queryDatabase.run({ purpose: "x", sql: `SELECT * FROM "ShiftEntry"` }, ctx)).toMatchObject({ ok: false, text: expect.stringContaining("closed") });
    expect(h.query).not.toHaveBeenCalled();
  });

  it("takes no attached sheets any more", () => {
    expect(Object.keys(queryDatabase.schema.properties ?? {})).toEqual(["purpose", "sql"]);
  });
});
