import "server-only";
import type { Request } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/server/errors";
import { storePaper } from "@/lib/server/uploads";
import { apiFileExt, keptFile, type ApiFileKind } from "@/lib/server/ai/apiFiles";
import { reportFor, type RecordedFile } from "@/lib/server/tracking";
import { isoOf, parseISODate, toISODate } from "@/lib/domain/dates";
import { linesOf, refsOf } from "@/lib/domain/requests";
import type { ProductLine } from "@/lib/domain/lines";
import { orderStates } from "@/lib/tracking/managementReport";
import { orderPartsOf } from "@/lib/tracking/engine";
import { itemsCounts, itemsSummary, requestItems, requestOrdersOf, type ItemCounts, type RequestItem, type RequestOrder } from "@/lib/tracking/requests";
import type { RequestInput } from "@/lib/schemas/requests";

// Requests (#998, Beda 16-12): what management asks of Beda, kept one row each (Request), with the state now of the
// numbers each names (the orders of the newest recorded day's whole-day run, lib/tracking/requests.ts) and the reply
// Claude prepared when Beda asked for one (the app writes none, #1037). The screen's action (app/requests/actions.ts) and the API's card (lib/server/ai/tools/requests.ts) both save
// through saveRequest; every change is in Change history (Request is a trigger table, lib/db.ts AUDITED_TABLES).

/** A request as the screen, the API and the report read it. */
export interface RequestView {
  id: number;
  received: string;
  fromName: string;
  subject: string;
  ask: string;
  kind: string;
  priority: string;
  due: string | null;
  status: string;
  lines: ProductLine[];
  refs: string[];
  answer: string;
  /** The reply Claude prepared through the API when Beda asked (#1037); "" while none. */
  reply: string;
  sourceText: string;
  files: RecordedFile[];
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  /** Each number with the orders it names now. */
  items: RequestItem[];
  /** The orders in short ("3 MOs: 1 delayed, 2 in progress"). */
  summary: string;
  /** The orders counted once each, and the numbers on no plan (#1023). */
  counts: ItemCounts;
}

/** A kept request's files, in order. */
export const filesOfRequest = (r: Pick<Request, "files">): RecordedFile[] => filesOf(r.files);
const filesOf = (v: unknown): RecordedFile[] => (Array.isArray(v) ? v.filter((f): f is RecordedFile => !!f && typeof f === "object" && typeof (f as RecordedFile).name === "string") : []);

function viewOf(r: Request, orders: readonly RequestOrder[]): RequestView {
  const items = requestItems(r.refs, orders);
  return {
    id: r.id, received: toISODate(r.received), fromName: r.fromName, subject: r.subject, ask: r.ask, kind: r.kind, priority: r.priority,
    due: r.due ? toISODate(r.due) : null, status: r.status, lines: linesOf(r.lines), refs: r.refs, answer: r.answer, reply: r.reply, sourceText: r.sourceText,
    files: filesOf(r.files), createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(), createdBy: r.createdBy, updatedBy: r.updatedBy,
    items, summary: itemsSummary(items), counts: itemsCounts(items),
  };
}

/** The orders of the plans now (the newest recorded day's whole-day run) and its day; none while nothing is recorded. */
async function ordersNow(): Promise<{ orders: RequestOrder[]; asOf: string | null }> {
  const rep = await reportFor(null, "full");
  if (!rep?.out.result) return { orders: [], asOf: null };
  return { orders: requestOrdersOf(orderStates(rep.out), orderPartsOf(rep.out)), asOf: rep.rd !== null ? isoOf(rep.rd) : null };
}

/** Every request, newest first, with its numbers' state now; `ids` narrows them. */
export async function requestsView(o: { ids?: readonly number[] } = {}): Promise<{ rows: RequestView[]; asOf: string | null }> {
  const [rows, now] = await Promise.all([
    prisma.request.findMany({ where: o.ids ? { id: { in: [...o.ids] } } : undefined, orderBy: [{ received: "desc" }, { id: "desc" }] }),
    ordersNow(),
  ]);
  return { rows: rows.map((r) => viewOf(r, now.orders)), asOf: now.asOf };
}

/** One request as kept (no figures), or null. */
export const requestOf = (id: number) => prisma.request.findUnique({ where: { id } });

/** The email's screenshots or PDF an account sent through the API (POST /api/v1/files), kept with the papers' store by their
 *  hash; why not (a sentence) when one is not the account's. */
export async function keepRequestFiles(userId: number, fileIds: readonly number[]): Promise<RecordedFile[] | string> {
  const out: RecordedFile[] = [];
  for (const id of [...new Set(fileIds)]) {
    const f = await keptFile(userId, id, ["image", "pdf"], { bytes: true });
    if (!f) return `File #${id} is not a photo or PDF this account sent (POST /api/v1/files).`;
    const url = await storePaper(f.sha256, apiFileExt(f.kind as ApiFileKind, f.type), Buffer.from(f.data));
    out.push({ name: f.name, url, size: f.size, sha256: f.sha256 });
  }
  return out;
}

/** Saves a request (made when it has no id, else changed whole), with files added to those it keeps and the kept ones at
 *  `remove` (1 = the first) taken off it (a screenshot re-shot, #1023); its id. */
export async function saveRequest(input: RequestInput, by: string | null, files: readonly RecordedFile[] = [], remove: readonly number[] = []): Promise<{ id: number; made: boolean }> {
  const received = parseISODate(input.received)!, due = input.due ? parseISODate(input.due) : null;
  const data = {
    received, fromName: input.fromName, subject: input.subject, ask: input.ask, kind: input.kind, priority: input.priority, status: input.status, due,
    lines: linesOf(input.lines), refs: refsOf(input.refs), answer: input.answer, ...(input.sourceText !== undefined ? { sourceText: input.sourceText } : {}),
    ...(input.reply !== undefined ? { reply: input.reply } : {}),
    updatedBy: by,
  };
  if (input.id === null) {
    const made = await prisma.request.create({ data: { ...data, files: [...files] as object[], createdBy: by }, select: { id: true } });
    return { id: made.id, made: true };
  }
  const was = await prisma.request.findUnique({ where: { id: input.id }, select: { files: true } });
  if (!was) throw new UserError(`Request #${input.id} is not there any more: reload the page.`, "stale");
  const all = filesOf(was.files), kept = all.filter((_, n) => !remove.includes(n + 1));
  const added = files.filter((f) => !kept.some((k) => k.url === f.url));
  const changed = added.length > 0 || kept.length !== all.length;
  await prisma.request.update({ where: { id: input.id }, data: { ...data, ...(changed ? { files: [...kept, ...added] as object[] } : {}) } });
  return { id: input.id, made: false };
}
