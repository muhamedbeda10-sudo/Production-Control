import "server-only";
import { deleteReportFor, quickReportsOf, reportFor, reportsFor, saveReportFor, type SaveReportInput } from "@/lib/server/ai/reports";
import { REPORT_KIND_LABEL, REPORT_LIMITS, REPORT_PARTS, REPORT_PERIODS, REPORT_PERIOD_LABEL, mergeReportSpec, periodOf, reportKindOf, resolveReportPeriod, sheetForPeriod, type ReportPart, type ReportPeriod, type ReportSheetSpec, type ReportSpec, type ResolvedPeriod } from "@/lib/domain/aiReports";
import { reportIdeaByKey, reportIdeaOpenTo, reportIdeasFor } from "@/lib/domain/reportIdeas";
import { MAX_FILE_SHEETS } from "@/lib/domain/sheetLayout";
import { LIKE_SCHEMA, SHEET_ENTRY_SCHEMA, STYLE_SCHEMA, lookFor, makeWorkbook, sheetProblem, sheetTakes, type FileInput, type Input as SheetInput, type LikeInput } from "./sheets";
import { lookNote, readLook } from "@/lib/domain/sheetLook";
import { readableFile } from "../files";
import { readTemplate } from "../template";
import type { ReadTool } from "./types";

// Saved reports: how a person wants a report made, kept under a name so the
// assistant makes it the same way every time (lib/domain/aiReports.ts). A
// report is the person's own, like a memory — saving or deleting one changes
// nothing in the plant, so it runs at once, in a chat they are in. Running
// one builds its Excel file (make_excel's own rules and limits) with the
// period read against today, and hands the model the layout of a written
// report to follow to the column — in a chat or in an automation's run. A
// saved report is changed in part: get_report reads it whole, save_report
// with its id replaces only what the change gives. The ready-made reports
// (lib/domain/reportIdeas.ts) are listed for the assistant to recommend, and
// kept as the person's own by their key.

const str = (maxLength: number, description: string) => ({ type: "string" as const, minLength: 1, maxLength, description });
const PERIOD = { type: "string" as const, enum: REPORT_PERIODS, description: `The period the sheets cover, read against the day the report runs — ${REPORT_PERIODS.map((p) => `${p}: ${REPORT_PERIOD_LABEL[p]}`).join("; ")}. A sheet that fixes its own from/to, month or day keeps them.` };

/** What is wrong with a report's sheet past its schema: make_excel's own
 *  rules, and no file of this chat (gone from the next one). */
function reportSheetProblem(s: SheetInput): string | null {
  if (s.sheet === "table") return "A saved report cannot carry a written table (its figures are one run's) — save the report's layout; each run makes its file from the tables it writes (make_excel's table sheets).";
  if (s.sheet === "attached") return "A saved report cannot carry an attached file (it lives in this chat alone) — make its sheet from the app's own sheets or a query instead.";
  if (s.files?.length) return "A saved report cannot read an attached file (it lives in this chat alone) — its query reads the app's own tables.";
  return sheetProblem(s);
}

/** save_report's input: the head and the spec flat, its sheets optional (a written report has none). */
type SaveInput = Omit<SaveReportInput, "spec" | "form"> & Omit<ReportSpec, "sheets" | "form"> & { sheets?: ReportSheetSpec[]; like?: LikeInput; idea?: string; remove?: ReportPart[]; form?: { file: number } };

const WHICH_REPORT = "Say which report: its id or its name.";
/** A report named by its id or its name that the person has none of. */
const noSuchReport = (i: { id?: number; name?: string }) =>
  ({ ok: false as const, text: i.id ? `There is no saved report #${i.id} the person may run.` : `No saved report is called "${i.name}" — list_reports has the ones there are.` });

/** What a report keeps, in a line — said back after a save, so a change in part is told as it stands. */
function keepsLine(spec: ReportSpec): string {
  return [
    spec.form ? `the form "${spec.form.name}"` : "",
    spec.sheets.length > 0 ? `${spec.sheets.length} sheet${spec.sheets.length === 1 ? "" : "s"} (${spec.sheets.map((s) => s.tab ?? s.sheet).join(", ")})` : "",
    spec.layout ? (spec.form ? "its filling map" : "a written layout") : "",
    spec.period ? `the period ${REPORT_PERIOD_LABEL[spec.period].toLowerCase()}` : "",
    spec.instruction ? "an instruction" : "",
    readLook(spec.style?.look) ? "a model file's look" : "",
  ].filter(Boolean).join(", ");
}

/** What a change by the assistant does, for the report's history: the parts it gives and drops. */
function changeNote(i: SaveInput): string {
  const given = [
    i.sheets?.length ? "sheets" : "", i.layout ? "layout" : "", i.instruction ? "instruction" : "", i.period ? "period" : "",
    i.style ? "style" : "", i.like ? "look" : "", i.fileName ? "file name" : "", i.about ? "description" : "", i.form ? "form" : "",
  ].filter(Boolean);
  if (i.shared !== undefined) given.push("sharing");
  const dropped = i.remove?.length ? `${given.length ? "; " : ""}dropped ${i.remove.join(", ")}` : "";
  return `Changed by the assistant: ${given.length || dropped ? `${given.join(", ")}${dropped}` : "name"}`;
}

export const saveReportTool: ReadTool<SaveInput> = {
  kind: "read",
  name: "save_report",
  title: "Saving the report",
  liveOnly: true,
  // two changes to one report in a turn run one after the other: each starts from what the other kept
  serial: true,
  description:
    `Save how a report is made, under a name, so you make it the same way every time the person asks for it by name ("the monthly material report", "Thursday's welding pack", "the daily production report") — by hand, from the chat's tiles, or in an automation. Save when they say "save this report", "remember this format", "keep it like this", "احفظ الشكل ده", "خليه دايمًا كده", "make this every month", or ask for the same report again with the same layout. A report is an Excel file, a written report, or both. FILE: the sheets of ONE Excel file exactly as make_excel takes them (each sheet's kind, inputs, columns, splitBy, totals, nonBlank and a tab name — up to ${MAX_FILE_SHEETS}), the file's style and name. WRITTEN: layout — the shape of the report as it stands in the answer the person settled on, read off that answer: its title and headings in order, each table with its exact columns in order and the order of its rows (what is a row, what is a column — departments as rows and items as columns, say), its total rows, the charts and where they go, the language, what is left out; and under each part which data it reads (the tool or query, its filters) so the next run reads the same, to the column. Either: a RELATIVE period (lastMonth, last7, yesterday …) filled into every sheet's dates and read for the layout's data when it runs — leave a sheet's from/to, month and day out so the period fills them; fix them only for a sheet that must always read one month — and an instruction: what you write with it each time (the summary, which charts, the language, what to compare) — in the person's words, standing on its own. Pass id to rewrite one of the person's own reports (list_reports): when they change the shape of a saved report ("put the totals first"), rewrite its layout with the change. shared makes it everyone's to run (each with their own permissions) — an admin's call. Then say it is saved, and that "run the report «name»" makes it from now on.`,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["name"],
    properties: {
      id: { type: "integer", minimum: 1, description: "The saved report to change (read it with get_report first); leave out for a new one. With an id, ONLY the parts you give change — each replaces the saved part whole (all the sheets, the whole layout) — and what you leave out stays as saved; remove drops a part. The person's own is changed in place; another person's shared one stays as it is and the changed report is kept as the person's own copy." },
      remove: { type: "array", maxItems: REPORT_PARTS.length, items: { type: "string", enum: REPORT_PARTS }, description: "With id: the saved parts to drop — sheets (no Excel file any more), layout, instruction, period (each sheet then reads as it fixes it), style, look (the model file's), fileName. A report still needs its sheets, its layout, a look or a form." },
      form: {
        type: "object", additionalProperties: false, required: ["file"],
        description: "Keep the FORM itself with the report: an Excel workbook (.xlsx) the person attached in this chat (file #N) — their daily report form, a customer's sheet, any template with labels, boxes and formulas — so it is filled in again on any day, in any chat or by an automation, without being attached again (\"save this form\", \"احفظ الفورم دي\", \"املاها كل يوم\"). Save it once you filled it and they are happy with the result. Give layout as its FILLING MAP — each cell or table range you filled (sheet and address), what goes in it and the data it reads (the tool or query, its filters) — so every run fills the same cells the same way; period for the day or period it is filled for; instruction for what you say with the filled file. No sheets go with a form. A report changed by its id keeps the form it has unless a new workbook is given.",
        properties: { file: { type: "integer", minimum: 1, description: "The attached workbook's number in this chat (file #N)." } },
      },
      idea: str(60, "Keep a ready-made report as the person's own: its key from list_report_ideas. Its sheets, layout, period and instruction are taken as they are; a part you give replaces its own. Give its name as name, or the name the person wants."),
      name: str(REPORT_LIMITS.name, "The report's name, as the person calls it."),
      about: str(REPORT_LIMITS.about, "One line on what it is for."),
      sheets: { type: "array", maxItems: MAX_FILE_SHEETS, items: SHEET_ENTRY_SCHEMA, description: "The Excel file's sheets, as make_excel's sheets entries — a tab naming each. Leave out for a written report alone." },
      style: STYLE_SCHEMA,
      like: { ...LIKE_SCHEMA, description: "Keep the LOOK of a model Excel workbook the person attached (file — an .xlsx) with this report, so its file is made like the model on every run; or, with no sheets and no layout, save the look alone as a FORMAT under the name — any file is then made in it with make_excel's like {report: name} (\"save this format as «ATC plan»\", \"احفظ الشكل ده\"). The model file itself goes after 14 days; the look is kept. A report rewritten by its id keeps the look it has unless a new model is given." },
      period: PERIOD,
      fileName: str(REPORT_LIMITS.fileName, "The file's name without .xlsx; the report's name when left out."),
      instruction: str(REPORT_LIMITS.instruction, "What you write with it each time it runs — summary, charts, comparisons, language — standing on its own."),
      layout: str(REPORT_LIMITS.layout, "A written report's shape, followed to the column on every run: title and headings in order; each table's columns in order and its rows' order; total rows; charts; language; and under each part the data it reads (tool or query, filters). Leave out for an Excel file alone."),
      shared: { type: "boolean", description: "Everyone with the assistant may run it (default: the person alone) — an admin's call." },
    },
  },
  parse(raw) {
    const i = raw as unknown as SaveInput;
    const sheets = i.sheets ?? [];
    if (i.form && i.idea) return "Give a form (the person's own workbook) or an idea (a ready-made report), not both.";
    if (sheets.length === 0 && !i.layout?.trim() && !i.like && !i.id && !i.idea && !i.form) return "Give the report its sheets (an Excel file), its layout (a written report), or both — or, for a format alone, the model workbook (like).";
    if (i.remove?.length && !i.id) return "remove drops a part of a saved report — give the report's id with it.";
    if (i.id && i.idea) return "Give an id (a saved report to change) or an idea (a ready-made one to keep), not both.";
    for (const [n, entry] of sheets.entries()) {
      const problem = reportSheetProblem(entry as SheetInput);
      if (problem) return `Sheet ${n + 1}: ${problem}`;
    }
    return { ...i, sheets };
  },
  async run(i, ctx) {
    // a shared report's instruction is followed in everyone's chats: an admin's to share
    if (i.shared && !ctx.user.isAdmin) return { ok: false, text: "Only an admin may share a report with everyone — it is saved for the person alone when shared is left out." };
    const { id, name, about, shared, sheets, like, idea: ideaKey, remove, form: formAsked, ...rest } = i;
    const idea = ideaKey ? reportIdeaByKey(ideaKey) : null;
    if (ideaKey && !idea) return { ok: false, text: `There is no ready-made report "${ideaKey}" — list_report_ideas has their keys.` };
    if (idea && !reportIdeaOpenTo(idea, ctx.hidden)) return { ok: false, text: `"${idea.name}" reads a screen that is not opened for this person, so it cannot be kept for them.` };
    // the model's look, read off the attached workbook now — and the report the id names
    const [look, named, formFile] = await Promise.all([like ? lookFor(like, ctx) : null, id ? reportFor(ctx.user.id, { id }) : null, formAsked ? readableFile(ctx, formAsked.file) : null]);
    if (look && "error" in look) return { ok: false, text: look.error };
    // the form to keep: the attached workbook, read once as one that can be filled
    if (formFile && "error" in formFile) return { ok: false, text: formFile.error };
    const formRead = formFile ? await readTemplate(formFile, { rows: 1 }) : null;
    if (formRead && "error" in formRead) return { ok: false, text: formRead.error };
    const attached = formFile && formRead ? { name: formFile.name, data: formFile.data, lost: formRead.lost } : null;
    const change: ReportSpec = { ...rest, sheets: sheets ?? [], ...(look ? { style: { ...rest.style, look } } : {}) };
    // someone else's shared report is never rewritten: the change is kept as the person's own copy
    const copyOf = named && named.ownerId !== ctx.user.id ? named : null;
    // what a new report starts from: the shared one it copies, or a ready-made one
    const base = copyOf?.spec ?? idea?.spec;
    // the workbook that goes with it: the one attached now, else the one the copied report keeps
    const form = attached ? { form: { name: attached.name, data: attached.data } } : copyOf?.spec.form ? { form: { copyOf: copyOf.id } } : {};
    const r = await saveReportFor(ctx.user.id, id && !copyOf
      // the person's own: only the parts given change, read and written in one transaction
      ? { id, name, about, shared, spec: change, partial: { remove }, note: changeNote(i), ...form }
      : { name, about: about ?? copyOf?.about ?? idea?.about, shared, spec: base ? mergeReportSpec(base, change, remove) : change, ...form });
    if (!r.ok) return { ok: false, text: r.error };
    const spec = r.spec;
    const kept = readLook(spec.style?.look);
    // what a workbook just kept needs said, on a new form and on one replaced
    const formNote = attached
      ? `${spec.layout ? "" : " It has NO filling map: save one (layout) so every run fills the same cells."}${attached.lost.length > 0 ? ` A filled copy does not carry the form's ${attached.lost.join(", ")} — say so.` : ""}`
      : "";
    const made = reportKindOf(spec);
    const kind = REPORT_KIND_LABEL[made].toLowerCase();
    const forAll = shared ? ", shared with everyone" : "";
    if (copyOf) return { ok: true, text: `Saved report #${r.id} "${r.name}" (${kind}) as the person's own — a changed copy of ${copyOf.ownerName}'s shared report #${copyOf.id}, which stays as it is. The copy keeps: ${keepsLine(spec)}. Say so, and what changed.${formNote}`, changed: "reports" };
    if (id) return { ok: true, text: `Saved report #${r.id} "${r.name}" (${kind}) as changed — it now keeps: ${keepsLine(spec)}${forAll}. Say in a line or two what changed and what stayed.${formNote}`, changed: "reports" };
    if (attached) {
      return { ok: true, text: `Saved the form #${r.id} "${r.name}": the workbook "${attached.name}" is kept with it${spec.layout ? ", with its filling map" : ""}${spec.period ? `, filled for ${REPORT_PERIOD_LABEL[spec.period].toLowerCase()}` : ""}${forAll}. Say so, and that "run the report «${r.name}»" fills it in from now on — in any chat, or on a schedule by an automation — with no need to attach the file again; it is on their Reports pane under Forms, where View shows the form as it looks and the bin deletes it.${formNote}`, changed: "reports" };
    }
    if (made === "format") return { ok: true, text: `Saved the format #${r.id} "${r.name}": ${lookNote(kept!)}${forAll}. Say so, and that any file can now be asked for "in the format «${r.name}»" (make_excel's like {report: "${r.name}"}) — the model file is no longer needed.`, changed: "reports" };
    return { ok: true, text: `Saved report #${r.id} "${r.name}" (${kind}${kept ? `, in ${lookNote(kept)}` : ""})${forAll}. Say so, and that "run the report «${r.name}»" makes it from now on${spec.period ? ` for ${REPORT_PERIOD_LABEL[spec.period].toLowerCase()}` : ""} — it is on their Reports pane too, to run, rename or share.`, changed: "reports" };
  },
};

export const listReportsTool: ReadTool<Record<string, never>> = {
  kind: "read",
  name: "list_reports",
  title: "Looking up the saved reports",
  cacheable: true,
  description: "The saved reports the person may run: their own and the ones shared with everyone — each with its id, name, what it is for, what it makes (an Excel file, a written report, both, a format, or a form filled in — with the form's file name), its sheets, its period and whose it is. Read it when they name a report, ask what reports there are, or before you save one with a name that may exist.",
  schema: { type: "object", properties: {}, additionalProperties: false },
  async run(_i, ctx) {
    const list = await reportsFor(ctx.user.id);
    if (list.length === 0) return { ok: true, text: "No saved reports yet — save_report keeps one when the person asks." };
    return { ok: true, text: JSON.stringify(list.map((r) => ({ id: r.id, name: r.name, about: r.about || undefined, makes: REPORT_KIND_LABEL[r.kind], form: r.form ?? undefined, look: r.look ? "keeps a model file's look (make_excel's like {report})" : undefined, sheets: r.sheets.length > 0 ? r.sheets : undefined, period: r.period ?? "as each sheet fixes it", owner: r.ownerId === ctx.user.id ? "mine" : r.ownerName, shared: r.shared }))) };
  },
};

export const getReportTool: ReadTool<{ id?: number; name?: string }> = {
  kind: "read",
  name: "get_report",
  title: "Reading the saved report",
  cacheable: true,
  description:
    "One saved report or format whole, as it is kept (list_reports has them) — by its id or its name: what it is for, whose it is, and its spec exactly as save_report takes it (its sheets with every input, style, period, fileName, instruction and layout — for a form, the layout is its filling map; a kept model file's look and a kept form's workbook are named, not listed). Read it BEFORE you change a saved report or format — \"add a column to the monthly report\", \"make it weekly\", \"put the stops first\", \"عدّل التقرير\", \"غيّر الفورمات\", \"ضيف عمود\" — then save_report with its id and ONLY the parts that change: a part you give replaces the saved one whole (to add a sheet give all the sheets; to change one heading give the whole layout with that change), what you leave out stays as saved, and remove drops a part. Another person's shared report is never rewritten: save_report with its id keeps the changed report as the person's own copy, the original as it was — say so. Read it too when the person asks what a report holds.",
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      id: { type: "integer", minimum: 1 },
      name: str(REPORT_LIMITS.name, "The report's name, as the person says it (theirs first, then the shared ones)."),
    },
  },
  parse(raw) {
    const i = raw as { id?: number; name?: string };
    return i.id || i.name ? i : WHICH_REPORT;
  },
  status: (i) => `Reading the saved report${i.name ? ` «${i.name}»` : ""}`,
  async run(i, ctx) {
    const r = await reportFor(ctx.user.id, { id: i.id, name: i.name });
    if (!r) return noSuchReport(i);
    // the look is named, not listed: it is the model file's every column
    const style: Record<string, unknown> = { ...r.spec.style };
    delete style.look;
    const look = readLook(r.spec.style?.look);
    const mine = r.ownerId === ctx.user.id;
    return {
      ok: true,
      text: JSON.stringify({
        id: r.id, name: r.name, about: r.about || undefined, makes: REPORT_KIND_LABEL[r.kind],
        owner: mine ? "mine" : r.ownerName, shared: r.shared,
        change: mine ? "save_report with this id and only the parts that change" : "not the person's own: save_report with this id and the parts that change keeps the changed report as their own copy — the original stays as it is",
        spec: { ...r.spec, style: Object.keys(style).length > 0 ? style : undefined, form: undefined },
        keepsForm: r.spec.form ? `"${r.spec.form.name}" — the workbook stays with the report through a change; leave form out unless a new workbook is attached (form {file})` : undefined,
        look: look ? `${lookNote(look)} — kept through a change unless a new model is given (like) or it is removed` : undefined,
      }),
    };
  },
};

export const listReportIdeasTool: ReadTool<Record<string, never>> = {
  kind: "read",
  name: "list_report_ideas",
  title: "Looking at the ready-made reports",
  cacheable: true,
  description:
    "The ready-made reports this plant can keep — the ones whose screens are opened to the person and that they have not saved yet: each one's key, name, what it holds, what it makes (an Excel file or a written report), its period and its sheets. Read it WITH list_reports when the person asks which report to use, what reports there are or could be, to suggest reports (\"اقترح عليا تقارير\", \"أنهي تقرير أستخدمه\", \"what should I be looking at every week\"), or asks for a report one of them already is — a daily production report, a weekly review, a day and night shift pack, a plan status pack, a monthly material or consumables report. Recommend what fits their work — a saved one first, then a ready-made one — each with what it holds and why it suits them, at most three; never a list of everything. Keep one for them when they say so: save_report with idea (its key) — it is then their own, to run and to change.",
  schema: { type: "object", properties: {}, additionalProperties: false },
  async run(_i, ctx) {
    // the names alone tell what is kept already
    const saved = await quickReportsOf(ctx.user.id);
    const ideas = reportIdeasFor({ hidden: ctx.hidden, savedNames: saved.map((r) => r.name) });
    if (ideas.length === 0) return { ok: true, text: "No ready-made report is left to offer this person — they keep them all, or the screens they read are not opened to them. list_reports has what they keep." };
    return {
      ok: true,
      text: JSON.stringify(ideas.map((i) => ({ key: i.key, name: i.name, holds: i.about, group: i.group, makes: REPORT_KIND_LABEL[i.kind], period: i.period ?? "as each sheet fixes it", sheets: i.sheets.length > 0 ? i.sheets : undefined }))),
    };
  },
};

interface RunInput {
  id?: number;
  name?: string;
  period?: ReportPeriod;
  from?: string;
  to?: string;
  screenSheets?: boolean;
}

/** A saved report's Excel file as make_excel takes it: its screens' sheets,
 *  each with the period's dates where it does not fix its own, its name and
 *  its style — run_report makes it, the Reports pane draws it. */
export function reportFileInput(r: { name: string; spec: ReportSpec }, period: ResolvedPeriod | null): FileInput {
  const sheets = r.spec.sheets.map((s) => (period ? sheetForPeriod(s, sheetTakes(s.sheet), period) : s) as SheetInput);
  return { sheets, name: r.spec.fileName || r.name, ...(r.spec.style ? { style: r.spec.style } : {}) };
}

export const runReportTool: ReadTool<RunInput> = {
  kind: "read",
  name: "run_report",
  title: "Making the saved report",
  makesFiles: true,
  description:
    "Run a saved report as it was saved (list_reports has them) — by its id or its name — for its own period read against today, or the period given now (period, or exact from/to). A FORM (a report that keeps the person's own workbook): the result is its filling map and how to fill — read the data the map names, then fill_excel with reportId: its id (read_excel_template with reportId first when the map does not name every cell), and give the filled file's link; never rebuild a form with make_excel. An Excel report: the result is make_excel's — the file's links, each sheet's rows — and the report's instruction, which you then follow for what you write with the file; always put the download and PDF links in the answer. A written report: the result is its layout and the period's dates — read the data each part names with your read tools for those dates, then write the report in EXACTLY that layout: the same title and headings in the same order, each table with the same columns in the same order and its rows in the saved order, the same totals, charts and language — the saved layout outranks the general shape of an answer. A report with both (a layout and saved sheets): the written report is the report, and its file is the report's own tables — make_excel with one table sheet per table as you write it, its links under the report; the saved screens' sheets hold other data and are NOT made, unless the person asks for those sheets themselves (the Daily log file, the raw sheets) — then call again with screenSheets true and name that file as what it is.",
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      id: { type: "integer", minimum: 1 },
      name: str(REPORT_LIMITS.name, "The report's name, as the person says it (theirs first, then the shared ones)."),
      period: PERIOD,
      from: { type: "string", format: "date", description: "An exact period instead: its first day (YYYY-MM-DD)." },
      to: { type: "string", format: "date", description: "Its last day; today when left out." },
      screenSheets: { type: "boolean", description: "A report with a layout and saved sheets: true also makes the saved screens' sheets as a file — only when the person asks for those sheets themselves. Left out, the report's file is its own tables alone." },
    },
  },
  parse(raw) {
    const i = raw as RunInput;
    if (!i.id && !i.name) return WHICH_REPORT;
    if (i.period && (i.from || i.to)) return "Give a period or exact dates, not both.";
    if (i.to && !i.from) return "Give the first day (from) with to.";
    if (i.from && i.to && i.from > i.to) return "from must not be after to.";
    return i;
  },
  status: (i) => `Making the saved report${i.name ? ` «${i.name}»` : ""}`,
  async run(i, ctx) {
    const r = await reportFor(ctx.user.id, { id: i.id, name: i.name });
    if (!r) return noSuchReport(i);
    // no period saved nor given: each sheet reads as it fixes it (its own default otherwise)
    const named = i.period ?? r.spec.period;
    const period = i.from ? periodOf(i.from, i.to ?? ctx.todayISO) : named ? resolveReportPeriod(named, ctx.todayISO) : null;
    const kind = reportKindOf(r.spec);
    // a format makes nothing by itself: it is the look of the files made after
    if (kind === "format") return { ok: true, text: JSON.stringify({ format: r.name, id: r.id, note: `"${r.name}" is a saved Excel format, not a report: make the file the person wants with make_excel and like {report: "${r.name}"} — ask what it should hold when they have not said.` }) };
    const head = {
      report: r.name, id: r.id, makes: REPORT_KIND_LABEL[kind],
      period: period ? `${period.from} – ${period.to}` : kind === "written" || kind === "form" ? `none saved — ${ctx.todayISO} (today) unless the person said when` : "as each sheet fixes it",
    };
    // a form is filled in as it is: its kept workbook, by the template tools
    if (r.spec.form) {
      return { ok: true, text: JSON.stringify({
        ...head, form: r.spec.form.name,
        fillingMap: r.spec.layout ?? "none saved — read the form's layout and work out what each label asks for",
        how: `Fill the kept form, never rebuild it with make_excel: read_excel_template with reportId ${r.id} for where everything is (skip it only when the filling map names every cell and range), read the data the map names for this period with your read tools, then ONE fill_excel with reportId ${r.id} and name "${r.spec.fileName || r.name} <the period's last day>". Put its download link in the answer.`,
        instruction: r.spec.instruction ?? "Say in a line what was filled and which cells were left empty, and why.",
      }) };
    }
    // a written report's file is its own tables; the screens' sheets saved with it only when asked for
    const withSheets = kind === "file" || (kind === "both" && i.screenSheets === true);
    const about = {
      ...head,
      ...(r.spec.layout ? { layout: r.spec.layout, follow: "Read the data each part of the layout names, for this period, with your read tools; then write the report in exactly this layout — title, headings, each table's columns and rows in this order, totals, charts, language. It outranks the general shape of an answer." } : {}),
      ...(r.spec.layout ? { fileOfReport: kind === "written"
        ? "Asked for this report as a file, an Excel or a PDF: after reading its data, make_excel with one table sheet per table of the report exactly as you write it (tab = the table's heading, the file's name and style title = the report's name), and give those links — the file then holds what the answer shows."
        : `This report comes with its file: after reading its data, make_excel with one table sheet per table of the report exactly as you write it (tab = the table's heading, the file's name and style title = the report's name), and give those links under the report — one file, holding what the answer shows. ${withSheets ? "The file made here is the saved screens' sheets, asked for by themselves: give its links apart, named as what it holds." : `The saved screens' sheets (${r.spec.sheets.map((s) => s.tab ?? s.sheet).join(", ")}) are not made and not mentioned; only when the person asks for them, run again with screenSheets true.`}`,
      } : {}),
      instruction: r.spec.instruction ?? (r.spec.layout ? "Write the report as its layout says." : "Say what the file holds, sheet by sheet, in a few lines."),
    };
    if (!withSheets) return { ok: true, text: JSON.stringify(about) };
    const made = await makeWorkbook(reportFileInput(r, period), ctx);
    if (!made.ok) return made;
    return { ...made, text: JSON.stringify({ ...about, ...JSON.parse(made.text) }) };
  },
};

export const deleteReportTool: ReadTool<{ id: number }> = {
  kind: "read",
  name: "delete_report",
  title: "Deleting the saved report",
  liveOnly: true,
  description: "Delete one of the person's own saved reports (its id is in list_reports) — only when they ask for it to go. The files it made stay in their chats.",
  schema: { type: "object", properties: { id: { type: "integer", minimum: 1 } }, required: ["id"], additionalProperties: false },
  async run(i, ctx) {
    return (await deleteReportFor(ctx.user.id, i.id)) ? { ok: true, text: `Deleted report #${i.id}.`, changed: "reports" } : { ok: false, text: `Report #${i.id} is not one of the person's own.` };
  },
};

export const REPORT_TOOLS = [saveReportTool, listReportsTool, getReportTool, listReportIdeasTool, runReportTool, deleteReportTool] as const;
