import "server-only";
import type { User } from "@prisma/client";
import { UserError } from "@/lib/server/errors";
import { FIGURE_SCREENS } from "@/lib/server/refresh";
import { MONTHLY_PLANS, readMonthlyPlanFile, typedOrderPlanFile, type AnyTypedOrder, type MonthlyPlan } from "@/lib/server/planFiles";
import { importWeekly } from "@/lib/server/planImport";
import { reviewPlanFile, savePlanFile, type PlanFile, type PlanReview } from "@/lib/server/tracking";
import { PLAN_KIND_LABEL } from "@/lib/domain/planImport";
import { weekReviewWords } from "@/lib/tracking/weeklyPlanWords";
import { keptFile } from "../apiFiles";
import { proposeTool } from "../actions";
import { TEXT } from "./recordActions";
import type { ActionDef } from "./types";

// A plan's Excel file through the API (#603, ADR 0076): sent first by POST /api/v1/files (its `fileId`), then brought
// in on a card made and saved by the screens' own functions (ADR 0061), as the person, with their rights: a monthly
// plan file of a line (TX, LV, MB) read, reviewed and saved (lib/server/planFiles.ts, reviewPlanFile / savePlanFile;
// Plan orders left the Plan Tracker 13-12, #625), one order typed the same way (propose_plan_order), and the TR weekly delivery plan (the Orders
// screen left 15-12: the API is its only way in; importWeekly: the dry run on the card, the import on Approve). No AI reads the file (ADR 0077): it goes
// in by its layout only.

const FILE_ID = { type: "integer", minimum: 1, description: "The file's id from POST /api/v1/files (an .xlsx sent with ?name=<its file name>)." } as const;
const LIST_MAX = 12;
const NAME: Record<MonthlyPlan, string> = { TX: "transformer", LV: "LV panel", MB: "meter box" };
const SCREENS = FIGURE_SCREENS;

/** The account's Excel file and its bytes, or why not. */
async function planBytes(userId: number, fileId: number): Promise<{ name: string; buffer: ArrayBuffer } | string> {
  const f = await keptFile(userId, fileId, "excel", { bytes: true });
  if (!f) return `File #${fileId} is not an Excel file this account sent (POST /api/v1/files).`;
  const bytes = Uint8Array.from(f.data);
  return { name: f.name, buffer: bytes.buffer };
}

/** A list on one card line: the first LIST_MAX, the rest counted. */
const listed = (items: readonly string[]) => (items.length > LIST_MAX ? `${items.slice(0, LIST_MAX).join(", ")} and ${items.length - LIST_MAX} more` : items.join(", "));

/** The models of orders the file names differently and are not applied (no `fix`). */
const modelOnlyOf = (v: PlanReview) => v.changed.filter((c) => !c.set.length && c.kept.length).map((c) => c.mo);

/** A plan review on a card: what it adds, changes, cancels and moves; null when it changes nothing. */
function reviewLines(v: PlanReview) {
  const cancels = v.changed.filter((c) => c.cancel), changes = v.changed.filter((c) => !c.cancel && c.set.length);
  if (!v.added.length && !changes.length && !cancels.length) return null;
  const modelOnly = modelOnlyOf(v);
  return {
    changes: [
      { label: "Orders added", after: v.added.length ? `${v.added.length}: ${listed(v.added.map((a) => `${a.mo} (${a.qty})`))}` : "none" },
      { label: "Orders changed", after: changes.length ? `${changes.length}: ${listed(changes.map((c) => `${c.mo} ${c.set.map((s) => `${s.field} ${s.was ?? "–"} → ${s.now ?? "–"}`).join(", ")}`))}` : "none" },
      ...(cancels.length ? [{ label: "Orders cancelled", after: `${cancels.length}: ${listed(cancels.map((c) => c.mo))}` }] : []),
      ...(v.notInFile.length ? [{ label: "In the plan, not in the file", after: `${v.notInFile.length}: ${listed(v.notInFile.map((n) => n.mo))} (kept)` }] : []),
      ...(v.otherMonth.length ? [{ label: "Kept under another month", after: `${v.otherMonth.length}: ${listed(v.otherMonth.map((o) => `${o.mo} (${o.month})`))}` }] : []),
      ...(modelOnly.length ? [{ label: "Model differences not applied", after: listed(modelOnly) }] : []),
      ...(v.skipped.length ? [{ label: "Products the line does not track", after: `${v.skipped.length} left out` }] : []),
      { label: `Orders of ${v.month}`, before: String(v.units.mos[0]), after: String(v.units.mos[1]) },
      { label: `Units of ${v.month}`, before: String(v.units.qty[0]), after: String(v.units.qty[1]) },
      ...(v.moved.length ? [{ label: "Orders whose figures move", after: `${v.moved.length}: ${listed(v.moved.map((m) => `${m.mo} ${m.was?.done ?? 0} → ${m.now.done} done`))}` }] : []),
    ],
    risk: (cancels.length || v.moved.length ? "high" : "low") as "high" | "low",
    snapshot: { at: v.at },
  };
}

/** A reviewed plan file saved as `by`, on the list it was reviewed against (`at`): stale and refusals said as UserError. */
async function saved(file: PlanFile, at: number, by: User, source: string, opts: { fix?: ReadonlySet<string>; reason?: string }) {
  const res = await savePlanFile(file, at, { id: by.id, name: by.name ?? by.email ?? null }, source, opts);
  if ("stale" in res) throw new UserError("The plan list changed since this card (a paper or another upload): propose it again.", "stale");
  if ("why" in res) throw new UserError(res.why);
  return res;
}

// ---------------------------------------------------------------- a monthly plan file

interface MonthlyIn { file_id: number; plan: MonthlyPlan; fix?: string[] }

/** The file read and reviewed against the plan list in force, or why it cannot go in (a sentence). */
async function reviewed(i: MonthlyIn, userId: number): Promise<{ name: string; review: PlanReview; file: PlanFile } | string> {
  const got = await planBytes(userId, i.file_id);
  if (typeof got === "string") return got;
  let file;
  try {
    file = await readMonthlyPlanFile(i.plan, got.buffer, got.name);
  } catch (e) {
    if (e instanceof UserError) return e.message;
    throw e;
  }
  if ("issues" in file) return `The file cannot go in as it is: ${file.issues.join(" ")}`;
  const review = await reviewPlanFile(file.file, new Set(i.fix));
  if (!review) return "The plan list is not loaded yet — try again in a minute.";
  return { name: got.name, review, file: file.file };
}

const monthlyCard: ActionDef<MonthlyIn> = {
  name: "propose_plan_file", title: "Bring in a monthly plan file", access: "plans.file", screens: SCREENS,
  line: (i) => (i.plan === "TX" ? "TR" : i.plan),
  description: "PROPOSE bringing a line's monthly plan file into its plan, as the plan file is saved: the transformers', the LV panels' (Sub-Station file) or the meter boxes' (DMB / SMB; a CT / Triple / Modular MB only one by hand). Send the .xlsx first by POST /api/v1/files?name=<its file name> (the month's sheet is picked by the name's MM-YYYY, else the one month sheet); file_id is its fileId. The file is read by its layout and compared with the plan list: the card shows the orders it adds, the ones it changes or cancels (quantity 0), an order of an earlier month it moves into its month with its production (#739), the ones not in the file, the units of the month before and after, and the orders whose figures move. fix: the MOs whose model differences (BoM / FG) the file corrects, as the screen's ticks; without them a model difference is only shown. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them, and only while the plan list reads as it did.",
  schema: {
    type: "object", additionalProperties: false, required: ["file_id", "plan"],
    properties: {
      file_id: FILE_ID,
      plan: { type: "string", enum: [...MONTHLY_PLANS], description: "The plan, by its code: the transformers', the LV panels' (USS / PSS) or the meter boxes'." },
      fix: { type: "array", maxItems: 2000, items: { type: "string", maxLength: 80 }, description: "MOs whose model differences the file corrects (the card lists them)." },
    },
  },
  async prepare(i, ctx) {
    const r = await reviewed(i, ctx.user.id);
    if (typeof r === "string") return r;
    const { review: v, name } = r, seen = reviewLines(v);
    if (!seen) return `The ${NAME[i.plan]} plan already reads as ${name} (${v.month}): nothing to bring in.${modelOnlyOf(v).length ? ` Model differences not applied (send them in fix): ${listed(modelOnlyOf(v))}.` : ""}`;
    return {
      title: `Bring ${name} into the ${NAME[i.plan]} plan (${v.month})`,
      summary: `The ${NAME[i.plan]} plan of ${v.month} from the file ${name}, as the plan file is saved, by the person through the API; the file is the reason kept for what it changes.`,
      ...seen,
    };
  },
  async execute(i, by: User, snap) {
    const r = await reviewed(i, by.id);
    if (typeof r === "string") throw new UserError(r);
    const res = await saved(r.file, Number(snap.at), by, r.name.slice(0, 300), { fix: new Set(i.fix), reason: `as the plan file ${r.name.slice(0, 300)}` });
    return `${r.name} brought into the ${NAME[i.plan]} plan (${r.review.month}) by ${by.name} through the API: ${res.added} orders added, ${res.changed} changed.`;
  },
};

// ---------------------------------------------------------------- the weekly delivery plan

interface WeeklyIn { file_id: number; plan_no: number; first_oven_day: string; sheet?: string; again?: boolean }

const rawOf = (i: WeeklyIn) => ({ kind: "weekly_tr", sheet: i.sheet, planNo: i.plan_no, startDate: i.first_oven_day });

const weeklyCard: ActionDef<WeeklyIn> = {
  name: "propose_weekly_plan", title: "Import the weekly plan", access: "plans.weekly", screens: SCREENS, line: () => "TR",
  description: "PROPOSE importing the TR weekly delivery plan file, (the only way in since the Orders screen left 15-12; an admin with the plans.import key): send the .xlsx first by POST /api/v1/files?name=<its file name>; file_id is its fileId, plan_no the weekly plan's number, first_oven_day its first oven day (YYYY-MM-DD), sheet the sheet to read (left out: \"week-<plan_no>\", else the only sheet). The card is the importer's dry run: the orders and oven days it reads, the plan's orders it replaces, its warnings. The import writes the engine's weekly rows of that week, the plan's one store that the screens and the planner read (ADR 0029, ADR 0084). A file imported before goes in again only with again: true (it replaces what was changed in the app since). It changes nothing by itself: it shows the person an approval card; imported only when they tap Approve, as them.",
  schema: {
    type: "object", additionalProperties: false, required: ["file_id", "plan_no", "first_oven_day"],
    properties: {
      file_id: FILE_ID,
      plan_no: { type: "integer", minimum: 1, maximum: 99_999, description: "The weekly plan's number." },
      first_oven_day: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "The plan's first oven day, YYYY-MM-DD." },
      sheet: TEXT("The sheet to import (left out: week-<plan_no>, else the only sheet).", 100),
      again: { type: "boolean", description: "Import a file imported before once more (the card says when it was)." },
    },
  },
  async prepare(i, ctx) {
    const got = await planBytes(ctx.user.id, i.file_id);
    if (typeof got === "string") return got;
    let run;
    try {
      run = await importWeekly(ctx.user, got.buffer, got.name, rawOf(i), { preview: true });
    } catch (e) {
      if (e instanceof UserError) return e.message;
      throw e;
    }
    const { result: r, params: p, prior } = run;
    if (!r.ok) return `The file cannot go in: ${r.error ?? "the importer refused it."}`;
    if (prior && !i.again) return `This file was already imported (${prior}). Ask the person; send again: true only if it really must go in once more.`;
    const warnings = r.warnings ?? [];
    return {
      title: `Import weekly plan ${p.planNo} from ${got.name}`,
      summary: `${PLAN_KIND_LABEL[p.kind]} ${p.planNo} from its first oven day ${p.startDate}, sheet "${r.sheetName ?? p.sheet}", by the person through the API.${prior ? ` Imported before (${prior}): this replaces what was changed in the app since.` : ""}`,
      changes: [
        { label: "Orders read", after: String(r.orderCount ?? 0) },
        { label: "Oven days read", after: String(r.scheduleCount ?? 0) },
        { label: "Plan orders replaced", after: String(r.replacedOrders ?? 0) },
        ...(warnings.length ? [{ label: "Warnings", after: `${warnings.length}: ${listed(warnings.map((w) => `row ${w.row}: ${w.message}`))}` }] : []),
        ...(r.review ? weekReviewWords(r.review, LIST_MAX).map((w) => ({ label: w.label, after: w.text })) : []),
      ],
      risk: "high",
      snapshot: {},
    };
  },
  async execute(i, by: User) {
    const got = await planBytes(by.id, i.file_id);
    if (typeof got === "string") throw new UserError(got);
    const { result: r, params: p } = await importWeekly(by, got.buffer, got.name, rawOf(i), { preview: false, again: i.again });
    return `Weekly plan ${p.planNo} imported from ${got.name} by ${by.name} through the API: ${r.orderCount ?? 0} orders, ${r.scheduleCount ?? 0} oven days.`;
  },
};

// ---------------------------------------------------------------- one order by hand (#625)

interface OrderIn {
  plan: MonthlyPlan; mo: string; month?: string; qty: number; reason?: string;
  bom?: string; fg?: string; soi?: string; kva?: number; kv?: string; type?: string; remark?: string;
  product?: string; design?: string; sec?: string;
}

/** The card's fields as the plan's typed order (the Plan Tracker's form had the same fields). */
const typedOf = (i: OrderIn): AnyTypedOrder => i.plan === "TX"
  ? { plan: "TX", order: { month: i.month ?? "", mo: i.mo, bom: i.bom ?? "", qty: i.qty, fg: i.fg, soi: i.soi, kva: i.kva ?? null, kv: i.kv, type: i.type, remark: i.remark } }
  : { plan: i.plan, order: { month: i.month ?? "", mo: i.mo, product: i.product ?? "", fg: i.fg ?? "", qty: i.qty, soi: i.soi, design: i.design, sec: i.sec } };

/** The typed order read and reviewed against the plan list, or why not (a sentence). */
async function orderReviewed(i: OrderIn): Promise<{ review: PlanReview; file: PlanFile } | string> {
  const read = await typedOrderPlanFile(typedOf(i));
  if ("issues" in read) return `Fix these first: ${read.issues.join("; ")}.`;
  const review = await reviewPlanFile(read.file); // a typed model is a correction by itself (no fix ticks, #400)
  if (!review) return "The plan list is not loaded yet — try again in a minute.";
  return { review, file: read.file };
}

const SOURCE = "typed through the API";

const orderCard: ActionDef<OrderIn> = {
  name: "propose_plan_order", title: "Add or change one plan order", access: "plans.file", screens: SCREENS,
  line: (i) => (i.plan === "TX" ? "TR" : i.plan),
  description: "PROPOSE one order of a line's monthly plan typed by hand: a new order (month like Dec-2026, MO, quantity and its model: bom for the transformers, product USS / PSS / DMB / SMB (or CT / Triple / Modular MB, tracked as a DMB) and fg for the LV panels and meter boxes), or an order of the list by its MO (in month, else its first month): its quantity (0 = cancelled), a transformer's remark, or its model corrected (bom / fg / product / design). A cancel or a model corrected needs reason (kept in Change history). The card shows the order added or what changes, the month's orders and units before and after, and the orders whose figures move. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them, and only while the plan list reads as it did.",
  schema: {
    type: "object", additionalProperties: false, required: ["plan", "mo", "qty"],
    properties: {
      plan: { type: "string", enum: [...MONTHLY_PLANS], description: "The plan, by its code: the transformers', the LV panels' (USS / PSS) or the meter boxes'." },
      mo: TEXT("The MO, like PF01/MO/45280-001 (or 45280-001).", 80),
      month: TEXT("The plan month, like Dec-2026: needed for a new order; for an order in two months, the one to change; a later month than its one month moves the order there with its production (#739).", 20),
      qty: { type: "integer", minimum: 0, maximum: 99_999, description: "The order's quantity in units; 0 cancels it." },
      reason: TEXT("Why the order is cancelled or its model corrected (kept in Change history).", 300),
      bom: TEXT("Transformers: the BoM (a new order's, or the corrected one).", 120),
      fg: TEXT("The FG code (a new LV / meter box order's; or the corrected one).", 120),
      soi: TEXT("A new order's SOI.", 120),
      kva: { type: "number", minimum: 0, description: "Transformers: a new order's KVA." },
      kv: TEXT("Transformers: a new order's KV.", 40),
      type: { type: "string", enum: ["-", "Dry"], description: "Transformers: a new order's type." },
      remark: TEXT("Transformers: the order's remark.", 1000),
      product: TEXT("LV panels / meter boxes: USS or PSS, DMB or SMB, CT / Triple / Modular MB (a new order's, or the corrected one).", 200),
      design: TEXT("LV panels / meter boxes: the design (the BOM), a new order's or the corrected one.", 200),
      sec: TEXT("LV panels / meter boxes: a new order's SEC.", 120),
    },
  },
  async prepare(i) {
    const r = await orderReviewed(i);
    if (typeof r === "string") return r;
    const v = r.review, seen = reviewLines(v);
    if (!seen) return `The ${NAME[i.plan]} plan already reads so for ${i.mo}: nothing to change.`;
    if (v.reasonAsked && !i.reason?.trim()) return `${v.reasonAsked} Ask the person and send it in reason.`;
    return {
      title: `${v.added.length ? "Add" : "Change"} ${i.mo} in the ${NAME[i.plan]} plan (${v.month})`,
      summary: `One order of the ${NAME[i.plan]} plan typed by the person through the API, saved as a plan file of one line${i.reason?.trim() ? `; the reason kept: ${i.reason.trim()}` : ""}.`,
      ...seen,
    };
  },
  async execute(i, by: User, snap) {
    const r = await orderReviewed(i);
    if (typeof r === "string") throw new UserError(r);
    const res = await saved(r.file, Number(snap.at), by, SOURCE, { reason: i.reason });
    return `${i.mo} saved in the ${NAME[i.plan]} plan (${r.review.month}) by ${by.name} through the API: ${res.added} added, ${res.changed} changed.`;
  },
};

export const PLAN_FILE_TOOLS = [proposeTool(monthlyCard), proposeTool(weeklyCard), proposeTool(orderCard)] as const;
