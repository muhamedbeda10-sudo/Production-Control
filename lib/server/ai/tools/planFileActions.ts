import "server-only";
import type { User } from "@prisma/client";
import { UserError } from "@/lib/server/errors";
import { readMonthlyPlanFile } from "@/lib/server/planFiles";
import { importWeekly } from "@/lib/server/planImport";
import { reviewPlanFile, savePlanFile, type PlanFile, type PlanReview } from "@/lib/server/tracking";
import { PLAN_KIND_LABEL } from "@/lib/domain/planImport";
import type { MonthlyPlan } from "@/lib/schemas/planUpload";
import { keptFile } from "../apiFiles";
import { proposeTool } from "../actions";
import { TEXT } from "./recordActions";
import type { ActionDef } from "./types";

// A plan's Excel file through the API (#603, ADR 0076): sent first by POST /api/v1/files (its `fileId`), then brought
// in on a card made and saved by the screens' own functions (ADR 0061), as the person, with their rights: a monthly
// plan file of a line (TX, LV, MB) as Plan orders on the Plan Tracker reads, reviews and saves it
// (lib/server/planFiles.ts, reviewPlanFile / savePlanFile), and the TR weekly delivery plan as the Orders Registry
// imports it (importWeekly: the dry run on the card, the import on Approve). No AI reads the file (ADR 0077): it goes
// in by its layout only.

const FILE_ID = { type: "integer", minimum: 1, description: "The file's id from POST /api/v1/files (an .xlsx sent with ?name=<its file name>)." } as const;
const LIST_MAX = 12;
const NAME: Record<MonthlyPlan, string> = { TX: "transformer", LV: "LV panel", MB: "meter box" };
const SCREENS = ["/tracker", "/dashboard", "/orders", "/trace", "/"];

/** The account's Excel file and its bytes, or why not. */
async function planBytes(userId: number, fileId: number): Promise<{ name: string; buffer: ArrayBuffer } | string> {
  const f = await keptFile(userId, fileId, "excel", { bytes: true });
  if (!f) return `File #${fileId} is not an Excel file this account sent (POST /api/v1/files).`;
  const bytes = Uint8Array.from(f.data);
  return { name: f.name, buffer: bytes.buffer };
}

/** A list on one card line: the first LIST_MAX, the rest counted. */
const listed = (items: readonly string[]) => (items.length > LIST_MAX ? `${items.slice(0, LIST_MAX).join(", ")} and ${items.length - LIST_MAX} more` : items.join(", "));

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
  description: "PROPOSE bringing a line's monthly plan file into its plan, as Plan orders on the Plan Tracker does: the transformers', the LV panels' (Sub-Station file) or the meter boxes' (DMB / SMB). Send the .xlsx first by POST /api/v1/files?name=<its file name> (the month's sheet is picked by the name's MM-YYYY, else the one month sheet); file_id is its fileId. The file is read by its layout and compared with the plan list: the card shows the orders it adds, the ones it changes or cancels (quantity 0), the ones not in the file, the units of the month before and after, and the orders whose figures move. fix: the MOs whose model differences (BoM / FG) the file corrects, as the screen's ticks; without them a model difference is only shown. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them, and only while the plan list reads as it did.",
  schema: {
    type: "object", additionalProperties: false, required: ["file_id", "plan"],
    properties: {
      file_id: FILE_ID,
      plan: { type: "string", enum: ["TX", "LV", "MB"], description: "The plan, by its code: the transformers', the LV panels' (USS / PSS) or the meter boxes'." },
      fix: { type: "array", maxItems: 2000, items: { type: "string", maxLength: 80 }, description: "MOs whose model differences the file corrects (the card lists them)." },
    },
  },
  async prepare(i, ctx) {
    const r = await reviewed(i, ctx.user.id);
    if (typeof r === "string") return r;
    const { review: v, name } = r;
    const cancels = v.changed.filter((c) => c.cancel), changes = v.changed.filter((c) => !c.cancel && c.set.length);
    const modelOnly = v.changed.filter((c) => !c.set.length && c.kept.length).map((c) => c.mo);
    if (!v.added.length && !changes.length && !cancels.length) return `The ${NAME[i.plan]} plan already reads as ${name} (${v.month}): nothing to bring in.${modelOnly.length ? ` Model differences not applied (send them in fix): ${listed(modelOnly)}.` : ""}`;
    return {
      title: `Bring ${name} into the ${NAME[i.plan]} plan (${v.month})`,
      summary: `The ${NAME[i.plan]} plan of ${v.month} from the file ${name}, as Plan orders saves it, by the person through the assistant; the file is the reason kept for what it changes.`,
      changes: [
        { label: "Orders added", after: v.added.length ? `${v.added.length}: ${listed(v.added.map((a) => `${a.mo} (${a.qty})`))}` : "none" },
        { label: "Orders changed", after: changes.length ? `${changes.length}: ${listed(changes.map((c) => `${c.mo} ${c.set.map((s) => `${s.field} ${s.was ?? "–"} → ${s.now ?? "–"}`).join(", ")}`))}` : "none" },
        ...(cancels.length ? [{ label: "Orders cancelled", after: `${cancels.length}: ${listed(cancels.map((c) => c.mo))}` }] : []),
        ...(v.notInFile.length ? [{ label: "In the plan, not in the file", after: `${v.notInFile.length}: ${listed(v.notInFile.map((n) => n.mo))} (kept)` }] : []),
        ...(modelOnly.length ? [{ label: "Model differences not applied", after: listed(modelOnly) }] : []),
        ...(v.skipped.length ? [{ label: "Products the line does not track", after: `${v.skipped.length} left out` }] : []),
        { label: `Orders of ${v.month}`, before: String(v.units.mos[0]), after: String(v.units.mos[1]) },
        { label: `Units of ${v.month}`, before: String(v.units.qty[0]), after: String(v.units.qty[1]) },
        ...(v.moved.length ? [{ label: "Orders whose figures move", after: `${v.moved.length}: ${listed(v.moved.map((m) => `${m.mo} ${m.was?.done ?? 0} → ${m.now.done} done`))}` }] : []),
      ],
      risk: cancels.length || v.moved.length ? "high" : "low",
      snapshot: { at: v.at },
    };
  },
  async execute(i, by: User, snap) {
    const r = await reviewed(i, by.id);
    if (typeof r === "string") throw new UserError(r);
    const res = await savePlanFile(r.file, Number(snap.at), { id: by.id, name: by.name ?? by.email ?? null }, r.name.slice(0, 300), { fix: new Set(i.fix), reason: `as the plan file ${r.name.slice(0, 300)}` });
    if ("stale" in res) throw new UserError("The plan list changed since this card (a paper or another upload): propose it again.", "stale");
    if ("why" in res) throw new UserError(res.why);
    return `${r.name} brought into the ${NAME[i.plan]} plan (${r.review.month}) by ${by.name} through the assistant: ${res.added} orders added, ${res.changed} changed.`;
  },
};

// ---------------------------------------------------------------- the weekly delivery plan

interface WeeklyIn { file_id: number; plan_no: number; first_oven_day: string; sheet?: string; again?: boolean }

const rawOf = (i: WeeklyIn) => ({ kind: "weekly_tr", sheet: i.sheet, planNo: i.plan_no, startDate: i.first_oven_day });

const weeklyCard: ActionDef<WeeklyIn> = {
  name: "propose_weekly_plan", title: "Import the weekly plan", access: "plans.weekly", screens: SCREENS, line: () => "TR",
  description: "PROPOSE importing the TR weekly delivery plan file, as Orders Registry › Weekly imports it (an admin with the plans.import key): send the .xlsx first by POST /api/v1/files?name=<its file name>; file_id is its fileId, plan_no the weekly plan's number, first_oven_day its first oven day (YYYY-MM-DD), sheet the sheet to read (left out: \"week-<plan_no>\", else the only sheet). The card is the importer's dry run: the orders and oven days it reads, the plan's orders it replaces, its warnings. The import also writes the engine's weekly rows of that week (ADR 0029). A file imported before goes in again only with again: true (it replaces what was changed in the app since). It changes nothing by itself: it shows the person an approval card; imported only when they tap Approve, as them.",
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
      summary: `${PLAN_KIND_LABEL[p.kind]} ${p.planNo} from its first oven day ${p.startDate}, sheet "${r.sheetName ?? p.sheet}", as the Orders Registry imports it, by the person through the assistant.${prior ? ` Imported before (${prior}): this replaces what was changed in the app since.` : ""}`,
      changes: [
        { label: "Orders read", after: String(r.orderCount ?? 0) },
        { label: "Oven days read", after: String(r.scheduleCount ?? 0) },
        { label: "Plan orders replaced", after: String(r.replacedOrders ?? 0) },
        ...(warnings.length ? [{ label: "Warnings", after: `${warnings.length}: ${listed(warnings.map((w) => `row ${w.row}: ${w.message}`))}` }] : []),
      ],
      risk: "high",
      snapshot: {},
    };
  },
  async execute(i, by: User) {
    const got = await planBytes(by.id, i.file_id);
    if (typeof got === "string") throw new UserError(got);
    const { result: r, params: p } = await importWeekly(by, got.buffer, got.name, rawOf(i), { preview: false, again: i.again });
    return `Weekly plan ${p.planNo} imported from ${got.name} by ${by.name} through the assistant: ${r.orderCount ?? 0} orders, ${r.scheduleCount ?? 0} oven days.`;
  },
};

export const PLAN_FILE_TOOLS = [proposeTool(monthlyCard), proposeTool(weeklyCard)] as const;
