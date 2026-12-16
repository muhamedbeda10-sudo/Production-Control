import "server-only";
import type { Request } from "@prisma/client";
import { keptFile } from "@/lib/server/ai/apiFiles";
import { filesOfRequest, keepRequestFiles, requestOf, requestsView, saveRequest } from "@/lib/server/requests";
import { UserError } from "@/lib/server/errors";
import { factoryDayISO, toISODate } from "@/lib/domain/dates";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { REQUEST_KINDS, REQUEST_KIND_IDS, REQUEST_PRIORITY_IDS, REQUEST_STATUS_IDS, isOpenRequest, requestKindLabel, requestStatusLabel } from "@/lib/domain/requests";
import { REQUEST_MAX, requestSchema, type RequestInput } from "@/lib/schemas/requests";
import { proposeTool } from "../actions";
import type { ActionDef, ReadTool } from "./types";

// Requests (#998, Beda 16-12) for the API: what management asks of Beda, read with the state now of the orders each
// names and the reply prepared for it (get_requests), and added or changed on an approval card (propose_request), saved by
// lib/server/requests.ts as the Requests screen saves. The email's screenshots come through POST /api/v1/files.

const DAY = { type: "string", format: "date" } as const;

interface GetIn { status?: "open" | "all" | (typeof REQUEST_STATUS_IDS)[number]; from?: string; ref?: string; ids?: number[] }

export const getRequests: ReadTool<GetIn> = {
  kind: "read", name: "get_requests", title: "Reading the requests", access: "requests.read",
  description:
    "The requests management sent Beda (Requests screen, #998): each one's day received, from, subject, ask, kind, priority, due, status, lines, numbers (SOI / MO / FG …), answer, the email's words, " +
    "and per number the orders it names on the plans now (done, left, status, due, expected / projected finish, the delay note's reason and recovery plan, all three lines), a BoM number (44003E19M14) names that BoM's MOs, and an open order gives each component's whole sets made (ready); the reply prepared for it, if any (the app writes none: when Beda asks for a reply, write it from these figures and keep it with propose_request reply). " +
    "status: open (new + in progress, the default), all, or one status; from: who asked (part of the name); ref: a number one names; ids: those requests.",
  schema: { type: "object", additionalProperties: false, properties: {
    status: { type: "string", enum: ["open", "all", ...REQUEST_STATUS_IDS] },
    from: { type: "string", maxLength: 120 }, ref: { type: "string", maxLength: 80 },
    ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 50 },
  } },
  async run(i) {
    const { rows, asOf } = await requestsView(i.ids ? { ids: i.ids } : {});
    const status = i.ids ? "all" : i.status ?? "open";
    const from = i.from?.trim().toLowerCase(), ref = i.ref?.trim().toUpperCase();
    const shown = rows.filter((r) => (status === "all" || (status === "open" ? isOpenRequest(r.status) : r.status === status))
      && (!from || r.fromName.toLowerCase().includes(from)) && (!ref || r.refs.some((x) => x.includes(ref))));
    if (!shown.length) return { ok: true, text: `No request${status === "all" ? "" : ` (${status})`} matches.` };
    return {
      ok: true,
      links: [{ label: "Requests", href: "/requests" }],
      text: JSON.stringify({
        asOf,
        requests: shown.map((r) => ({
          id: r.id, received: r.received, from: r.fromName, subject: r.subject, ask: r.ask, kind: requestKindLabel(r.kind), priority: r.priority, due: r.due,
          status: requestStatusLabel(r.status), lines: r.lines, refs: r.refs, answer: r.answer, files: r.files.map((f) => f.name), emailText: r.sourceText || undefined,
          orders: r.items.map((it) => ({ ref: it.ref, kind: it.kind, found: it.orders.length, orders: it.orders.map((o) => ({
            line: o.line, mo: o.mo, soi: o.soi, fg: o.fg, product: o.product, status: o.status, planned: o.planned, done: o.done, remaining: o.remaining,
            due: o.due, expected: o.expected, projected: o.projected, atRisk: o.atRisk || undefined, reason: o.reason || undefined, action: o.action || undefined, bom: o.bom || undefined,
            ready: o.status !== "Completed" && o.parts.length ? Object.fromEntries(o.parts.map((c) => [c.component, c.ready])) : undefined,
          })) })),
          summary: r.summary, reply: r.reply || undefined,
        })),
      }),
    };
  },
};

interface ProposeIn {
  id?: number; received?: string; from?: string; subject?: string; ask?: string; kind?: RequestInput["kind"]; priority?: RequestInput["priority"];
  due?: string; status?: RequestInput["status"]; lines?: RequestInput["lines"]; refs?: string[]; answer?: string; reply?: string; email_text?: string; photo_file_ids?: number[]; remove_files?: number[];
}

/** The request as it will be saved: what is sent over what it was (a new one: over the defaults); why not, a sentence. */
function formOf(i: ProposeIn, was: Request | null, today: string): RequestInput | string {
  const raw = {
    id: was?.id ?? null,
    received: i.received ?? (was ? toISODate(was.received) : today),
    fromName: i.from ?? was?.fromName ?? "", subject: i.subject ?? was?.subject ?? "", ask: i.ask ?? was?.ask ?? "",
    kind: i.kind ?? was?.kind ?? "explain", priority: i.priority ?? was?.priority ?? "normal", status: i.status ?? was?.status ?? "new",
    due: i.due !== undefined ? i.due || null : was?.due ? toISODate(was.due) : null,
    lines: i.lines ?? was?.lines ?? [], refs: i.refs ?? was?.refs ?? [], answer: i.answer ?? was?.answer ?? "",
    ...(i.email_text !== undefined ? { sourceText: i.email_text } : {}),
    ...(i.reply !== undefined ? { reply: i.reply } : {}),
  };
  const p = requestSchema.safeParse(raw);
  return p.success ? p.data : p.error.issues[0]?.message ?? "The request is not valid.";
}

const show = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v === null || v === undefined || v === "" ? "—" : String(v));

const requestCard: ActionDef<ProposeIn> = {
  name: "propose_request", title: "Add or change a request", access: "requests.edit", screens: ["/requests"],
  description: "PROPOSE adding a request management sent Beda (an email, a message) to Requests, or changing one (give its id from get_requests; only the fields sent change). " +
    `For a new one: received (the email's day), from (who asked, e.g. Hatem Aldawi), subject, ask (what is asked, in short), kind (${REQUEST_KINDS.map((k) => `${k.id} = ${k.label}`).join(", ")}), priority (high, normal, low), due (the day an answer or action is due; "" clears it), ` +
    "lines (TR / LV / MB it is about), refs (every SOI, MO, FG or other number the email names, as written: S01433-10, SF01/MO/20099-003, FG-LIB-PSC-AQ-AF-001), the email's words (email_text) and its screenshots (photo_file_ids from POST /api/v1/files, kept and shown beside the row; remove_files takes kept ones off by their place in get_requests' files, 1 = the first: to replace a screenshot, remove it and send the new one). " +
    "status: new, doing (in progress), answered, closed; answer: the reply given or what was done; reply: the reply you prepared when Beda asked for one (English, from get_requests' figures; shown on the request for him to copy and send; \"\" clears it). The numbers' state comes from the plans by themselves. " +
    "It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.",
  schema: {
    type: "object", additionalProperties: false,
    properties: {
      id: { type: "integer", minimum: 1, description: "The request to change; left out: a new one." },
      received: DAY, from: { type: "string", maxLength: REQUEST_MAX.from }, subject: { type: "string", maxLength: REQUEST_MAX.subject },
      ask: { type: "string", maxLength: REQUEST_MAX.ask }, kind: { type: "string", enum: [...REQUEST_KIND_IDS] }, priority: { type: "string", enum: [...REQUEST_PRIORITY_IDS] },
      due: { type: "string", maxLength: 10, description: "YYYY-MM-DD, or \"\" to clear it." }, status: { type: "string", enum: [...REQUEST_STATUS_IDS] },
      lines: { type: "array", items: { type: "string", enum: [...PRODUCT_LINES] }, maxItems: 3 },
      refs: { type: "array", items: { type: "string", maxLength: REQUEST_MAX.ref }, maxItems: REQUEST_MAX.refs },
      answer: { type: "string", maxLength: REQUEST_MAX.answer }, reply: { type: "string", maxLength: REQUEST_MAX.reply }, email_text: { type: "string", maxLength: REQUEST_MAX.source },
      photo_file_ids: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 10, description: "The email's screenshots (or a PDF) sent with POST /api/v1/files." },
      remove_files: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 20, description: "Kept screenshots to take off, by their place in get_requests' files (1 = the first)." },
    },
  },
  async prepare(i, ctx) {
    const was = i.id ? await requestOf(i.id) : null;
    if (i.id && !was) return `No request #${i.id} (get_requests lists them).`;
    const form = formOf(i, was, ctx.todayISO);
    if (typeof form === "string") return form;
    for (const id of i.photo_file_ids ?? []) if (!(await keptFile(ctx.user.id, id, ["image", "pdf"]))) return `File #${id} is not a photo or PDF this account sent (POST /api/v1/files).`;
    const wasFiles = was ? filesOfRequest(was) : [];
    if (i.remove_files?.length && !was) return "remove_files is for a request kept already (give its id).";
    for (const n of i.remove_files ?? []) if (!wasFiles[n - 1]) return `Request #${i.id} has no file ${n} (it keeps ${wasFiles.length}).`;
    const before: Record<string, unknown> = was ? { received: toISODate(was.received), fromName: was.fromName, subject: was.subject, ask: was.ask, kind: was.kind, priority: was.priority,
      status: was.status, due: was.due ? toISODate(was.due) : null, lines: was.lines, refs: was.refs, answer: was.answer } : {};
    const LABEL: Record<string, string> = { received: "Received", fromName: "From", subject: "Subject", ask: "Request", kind: "Kind", priority: "Priority", status: "Status", due: "Due", lines: "Lines", refs: "Numbers", answer: "Answer" };
    const after: Record<string, unknown> = { ...form, kind: requestKindLabel(form.kind), status: requestStatusLabel(form.status) };
    if (was) { before.kind = requestKindLabel(was.kind); before.status = requestStatusLabel(was.status); }
    const changes = Object.keys(LABEL).filter((k) => !was || show(before[k]) !== show(after[k])).map((k) => ({ label: LABEL[k], ...(was ? { before: show(before[k]) } : {}), after: show(after[k]) }));
    if (i.reply !== undefined && (!was || was.reply !== i.reply)) changes.push({ label: "Reply", ...(was ? { before: was.reply ? `${was.reply.length} characters` : "—" } : {}), after: i.reply ? i.reply : "—" });
    if (i.email_text !== undefined) changes.push({ label: "Email text", after: `${i.email_text.length} characters` });
    if (i.remove_files?.length) changes.push({ label: "Email screenshots taken off", before: i.remove_files.map((n) => wasFiles[n - 1].name).join(", "), after: "—" });
    if (i.photo_file_ids?.length) changes.push({ label: "Email screenshots", after: `${i.photo_file_ids.length} file(s)` });
    if (was && !changes.length) return "Nothing to change: the request already reads so.";
    return {
      title: was ? `Request #${was.id}: ${was.subject}` : `New request: ${form.subject}`,
      summary: `${was ? "Changed" : "Added"} as the Requests screen saves it, by the person through the API.`,
      changes, risk: "low", snapshot: { updatedAt: was?.updatedAt.toISOString() ?? null },
    };
  },
  async recheck(i, snapshot) {
    if (!i.id) return null;
    const now = await requestOf(i.id);
    return now && now.updatedAt.toISOString() === snapshot.updatedAt ? null : "The request changed since the card was made.";
  },
  async execute(i, by) {
    const was = i.id ? await requestOf(i.id) : null;
    if (i.id && !was) throw new UserError(`Request #${i.id} is not there any more.`, "stale");
    const form = formOf(i, was, factoryDayISO(new Date()));
    if (typeof form === "string") throw new UserError(form);
    const files = i.photo_file_ids?.length ? await keepRequestFiles(by.id, i.photo_file_ids) : [];
    if (typeof files === "string") throw new UserError(files);
    const saved = await saveRequest(form, by.name ?? by.email ?? null, files, i.remove_files ?? []);
    return `Request #${saved.id} ${saved.made ? "added" : "changed"} by ${by.name} through the API.`;
  },
};

export const REQUEST_TOOLS = [getRequests, proposeTool(requestCard)] as const;
