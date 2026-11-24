import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's worklist tools (lib/server/ai/tools/worklists.ts): the
// fabrication worklist's dates, lines taken off a worklist, the notes on a
// queue line (photos from the chat), and pieces sent back upstream — what each
// card says, which of the worklist's own actions it runs with what, and how it
// is undone — against a stubbed database, worklist and actions.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      masterOrder: { findUnique: fn() },
      worklistLineHide: { count: fn() },
      handoverEntry: { groupBy: fn(), findUnique: fn(), findFirst: fn() },
      planSchedule: { findFirst: fn() },
    },
    perms: new Set<string>(),
    sheet: null as unknown,
    files: new Map<number, unknown>(),
    snaps: {
      readQueueNote: fn(), restoreQueueNote: fn(), readReturn: fn(), cancelReturn: fn(), reopenReturn: fn(), readWorklistDates: fn(), restoreWorklistDates: fn(),
    },
    actions: {
      addQueueNote: fn(), updateQueueNote: fn(), setQueueNoteStatus: fn(), deleteQueueNote: fn(), setWorklistDate: fn(), clearWorklistDate: fn(),
      hideWorklistLine: fn(), unhideWorklistLine: fn(), returnToUpstream: fn(), redeliverReturn: fn(),
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: (_u: unknown, k: string) => h.perms.has(k) }));
vi.mock("@/lib/server/data", () => ({ getPlanNos: vi.fn() }));
// the floor's other read tools (floorReads.ts) import the queues from the same module
vi.mock("@/lib/server/floorList", () => ({
  // Floor → Fabrication's own lines, as its loader hands them over
  getFabFloorList: async () => ({
    plan: { leadDays: 4 },
    lines: [{ bom: "B1", item: "CF", itemLabel: "Core Frame", description: "1000 · 13.8/0.4", rows: [{ mo: "M1" }, { mo: "M3" }], received: 20, done: 6, waiting: 8, today: 2, sinceISO: "2026-10-09", ageDays: 3, urgent: true, held: 0, finished: false }],
  }),
}));
vi.mock("@/lib/server/execution", () => ({ getCutSheet: async () => h.sheet, getWeldingQueue: vi.fn(), getShotBlastQueue: vi.fn(), getPaintingQueue: vi.fn() }));
vi.mock("@/lib/server/ai/files", () => ({
  chatFile: async (_ctx: unknown, id: number) => h.files.get(id) ?? { error: `No file #${id} in this chat — the person attaches it with the paperclip.` },
  uploadOf: (f: { name: string; type: string }) => new File([new Uint8Array([1, 2, 3])], f.name, { type: f.type }),
}));
vi.mock("@/lib/server/rowSnapshots", () => h.snaps);
vi.mock("@/app/worklist/actions", () => h.actions);

import type { User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getCutWorklistTool } from "@/lib/server/ai/tools/worklists";
import { toolsFor } from "@/lib/server/ai/tools";

const sara = { id: 1, name: "Sara", isAdmin: false, isOwner: false } as User;
const ctx = (user: User = sara, hidden: string[] = []): ToolCtx => ({ user, hidden: new Set(hidden), now: new Date("2026-10-12T08:00:00Z"), todayISO: "2026-10-12", conversationId: 4 });

const tranche = (o: Record<string, unknown> = {}) => ({ bom: "B1", mo: "M1", description: "", item: "CF", deliveryISO: "2026-10-14", cutDueISO: "2026-10-12", qty: 10, remaining: 8, ...o });
const pool = (o: Record<string, unknown> = {}) => ({ bom: "B2", mo: "M2", description: "", item: "TC", target: 12, scheduled: 0, done: 2, available: 10, deliveryISO: null, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  h.perms.clear();
  h.files.clear();
  h.sheet = {
    today: new Date("2026-10-12T08:00:00Z"),
    dueNow: [tranche()],
    overdue: [tranche({ item: "TC", deliveryISO: "2026-10-05", cutDueISO: "2026-10-03" })],
    postponed: [tranche({ item: "TN", deliveryISO: "2026-10-30", overrideOrigISO: "2026-10-09" })],
    pushed: [], remarked: [pool({ remark: "steel late" })], unscheduled: [pool({ mo: "M3", item: "CB", available: 6 })],
    priority: [], held: [], hidden: [{ dept: "Cut", bom: "B4", mo: "M4", item: "CF" }],
  };
  h.prisma.masterOrder.findUnique.mockImplementation(async ({ where }: { where: { mo: string } }) => ({ bom: where.mo === "M2" ? "B2" : "B1" }));
  h.prisma.worklistLineHide.count.mockResolvedValue(0);
  h.prisma.handoverEntry.findFirst.mockResolvedValue(null);
  h.prisma.planSchedule.findFirst.mockResolvedValue(null);
  for (const f of Object.values(h.actions)) f.mockResolvedValue({ ok: true });
  h.snaps.readWorklistDates.mockResolvedValue([]);
  for (const f of [h.snaps.restoreQueueNote, h.snaps.cancelReturn, h.snaps.reopenReturn, h.snaps.restoreWorklistDates]) f.mockResolvedValue({ ok: true });
});

describe("get_cut_worklist", () => {
  it("gives each tranche the date set_worklist_date names it by, and the date-less lines with their pool", async () => {
    const out = JSON.parse((await getCutWorklistTool.run({}, ctx())).text);
    expect(out.today).toBe("2026-10-12");
    // the Floor page's lines: what the weekly plan asks of Fabrication by today, with how late each is
    expect(out.leadDays).toBe(4);
    expect(out.lines.rows).toEqual([{ section: "today", bom: "B1", item: "CF", name: "Core Frame", description: "1000 · 13.8/0.4", mos: ["M1", "M3"], orderQty: 20, cut: 6, toCut: 8, cutToday: 2, dueSince: "2026-10-09", lateDays: 3, urgent: true }]);
    expect(out.dueToday.rows[0]).toMatchObject({ line: "M1 CF", delivery: "2026-10-14", remaining: 8, origISO: "2026-10-14" });
    // a postponed tranche is named by its ORIGINAL plan date
    expect(out.postponed.rows[0]).toMatchObject({ line: "M1 TN", delivery: "2026-10-30", origISO: "2026-10-09", redated: true });
    expect(out.remarked.rows[0]).toEqual({ line: "M2 TC", bom: "B2", mo: "M2", item: "TC", pool: 10, remark: "steel late" });
    expect(out.notDated.rows[0]).toMatchObject({ line: "M3 CB", pool: 6 });
    expect(out.hidden).toEqual([{ line: "M4 CF", bom: "B4", mo: "M4", item: "CF" }]);
    // a person who does not see the fabrication worklist is not read it
    expect(toolsFor({ hidden: new Set(["worklist.cut"]) }).map((t) => t.name)).not.toContain("get_cut_worklist");
  });
});
