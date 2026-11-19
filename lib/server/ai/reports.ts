import "server-only";
import type { AiReport, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { readLook } from "@/lib/domain/sheetLook";
import {
  REPORT_LIMITS, cleanReportHead, formProblem, mergeReportSpec, readReportSpec, reportKindOf, reportSpecProblem, sameReportName,
  type AiQuickReport, type AiReportDetail, type AiReportView, type ReportPart, type ReportPeriod, type ReportSpec,
} from "@/lib/domain/aiReports";
import { reportIdeasFor, type ReportIdea, type ReportIdeaView } from "@/lib/domain/reportIdeas";
import { FORM_EDIT_LIMITS, formEditNote } from "@/lib/domain/formEdit";

// Saved reports (lib/domain/aiReports.ts): a person's own, listed with the
// ones others shared; written only through the assistant's tools, in a chat
// the person is in. A shared report runs as whoever runs it — with their
// permissions, never its owner's. A report is an Excel file (its sheets), a
// written report (its layout), or both. The Reports pane (components/
// AiReportsView.tsx) reads them whole and changes only what is the person's
// own to change without the assistant: the name, the description, the
// period, who it is shared with — and keeps a ready-made one or a copy of a
// shared one as theirs. A report may keep a FORM — the person's own workbook,
// filled in on every run: its bytes are the AiReportForm row, written and
// copied here with the report and read back only to be filled or downloaded.
// A form changed in place (edit_form) keeps its earlier states, a few of them
// (AiReportFormVersion), so the change can be undone — written only over the
// state that was read, under the form's own row lock.

const theirs = (userId: number) => ({ OR: [{ userId }, { shared: true }] });

/** Own first, then by name. */
const inOrder = <T extends { ownerId: number; name: string; id: number }>(list: T[], userId: number): T[] =>
  list.sort((a, b) => Number(b.ownerId === userId) - Number(a.ownerId === userId) || a.name.localeCompare(b.name, "en") || a.id - b.id);

function viewOf(r: AiReport & { user: { name: string } }, spec: ReportSpec | null = readReportSpec(r.spec)): AiReportView {
  return {
    id: r.id, name: r.name, about: r.about, ownerId: r.userId, ownerName: r.user.name, shared: r.shared,
    period: spec?.period ?? null,
    sheets: spec?.sheets.map((s) => (typeof s.tab === "string" && s.tab.trim() ? `${s.tab.trim()} (${s.sheet})` : s.sheet)) ?? [],
    kind: spec ? reportKindOf(spec) : "file",
    look: readLook(spec?.style?.look) !== null,
    form: spec?.form?.name ?? null,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** The reports this person may run: their own, then the ones shared with everyone. */
export async function reportsFor(userId: number): Promise<AiReportView[]> {
  const rows = await prisma.aiReport.findMany({ where: theirs(userId), include: { user: { select: { name: true } } } });
  return inOrder(rows.map((r) => viewOf(r)), userId);
}

/** The reports this person may run, each with what it keeps — for the Reports pane. */
export async function reportDetailsFor(userId: number): Promise<AiReportDetail[]> {
  const rows = await prisma.aiReport.findMany({ where: theirs(userId), include: { user: { select: { name: true } } } });
  return inOrder(rows.map((r) => {
    const spec = readReportSpec(r.spec);
    return { ...viewOf(r, spec), mine: r.userId === userId, layout: spec?.layout ?? "", instruction: spec?.instruction ?? "" };
  }), userId);
}

/** What the Reports pane shows one person. */
export interface ReportsData {
  reports: AiReportDetail[];
  ideas: ReportIdeaView[];
  /** Sharing with everyone is an admin's call. */
  canShare: boolean;
  /** How many more reports the person may keep. */
  left: number;
  /** Of them, how many more may keep a form. */
  formsLeft: number;
}

/** The Reports pane for a person: what they may run, and the ready-made
 *  reports their screens (`hidden`: the ones closed to them) let them keep. */
export async function reportsDataFor(user: { id: number; isAdmin: boolean }, hidden: ReadonlySet<string>): Promise<ReportsData> {
  const reports = await reportDetailsFor(user.id);
  const mine = reports.filter((r) => r.mine);
  const left = Math.max(0, REPORT_LIMITS.perUser - mine.length);
  return {
    reports,
    ideas: reportIdeasFor({ hidden, savedNames: reports.map((r) => r.name) }),
    canShare: user.isAdmin,
    left,
    formsLeft: Math.min(left, Math.max(0, REPORT_LIMITS.forms - mine.filter((r) => r.form).length)),
  };
}

/** The reports as the chat's tile offers them — the names alone, read on every chat open. */
export async function quickReportsOf(userId: number): Promise<AiQuickReport[]> {
  const rows = await prisma.aiReport.findMany({ where: theirs(userId), select: { id: true, name: true, userId: true } });
  return inOrder(rows.map((r) => ({ id: r.id, name: r.name, ownerId: r.userId })), userId).map(({ id, name }) => ({ id, name }));
}

/** One report this person may run — by its id, or its name (theirs first). */
export async function reportFor(userId: number, key: { id?: number; name?: string }): Promise<(AiReportView & { spec: ReportSpec }) | null> {
  let id = key.id;
  if (id === undefined) {
    if (!key.name) return null;
    const names = await prisma.aiReport.findMany({ where: theirs(userId), select: { id: true, name: true, userId: true } });
    const hits = names.filter((r) => sameReportName(r.name, key.name!));
    id = (hits.find((r) => r.userId === userId) ?? hits.sort((a, b) => a.id - b.id)[0])?.id;
    if (id === undefined) return null;
  }
  const row = await prisma.aiReport.findFirst({ where: { id, ...theirs(userId) }, include: { user: { select: { name: true } } } });
  if (!row) return null;
  const spec = readReportSpec(row.spec);
  return spec ? { ...viewOf(row, spec), spec } : null;
}

export interface SaveReportInput {
  id?: number;
  name: string;
  about?: string;
  spec: ReportSpec;
  shared?: boolean;
  /** With id — a change in part: `spec` holds only the parts that change
   *  (mergeReportSpec), `remove` the parts to drop, and a description left
   *  out stays as saved. Without it `spec` is the report whole. */
  partial?: { remove?: readonly ReportPart[] };
  /** A new report whose name the person already has takes the next free one
   *  ("name (2)") instead of being refused — a copy, a ready-made one. */
  freeName?: boolean;
  /** The form the report fills in: a workbook to keep with it (checked by
   *  the caller as one that can be filled), or the form of a report the
   *  person may run, copied. Left out, a report changed keeps the form it has. */
  form?: { name: string; data: Uint8Array<ArrayBuffer> } | { copyOf: number };
  /** What the change does, in a few words — kept with the report as it was, for its Undo. */
  note?: string;
}

type Saved = { ok: true; id: number; name: string; spec: ReportSpec } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

/** Two kept values that read the same, whatever the order of their keys. */
function sameJson(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown => (Array.isArray(v) ? v.map(norm) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])])) : v);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/** The next free name after one that is taken: "name (2)", "name (3)" … */
function freeName(name: string, taken: readonly string[]): string {
  const base = name.slice(0, REPORT_LIMITS.name - 6);
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!taken.some((t) => sameReportName(t, candidate))) return candidate;
  }
}

/** Keep a report, or (with id) change one of the person's own — whole, or in
 *  part, starting from the report as it is kept in the same transaction that
 *  writes it. The spec's sheets are checked by the caller against
 *  make_excel's own rules; a report has sheets, a layout, or both — or a
 *  model file's look. Hands back the report as it is now kept. */
export async function saveReportFor(userId: number, i: SaveReportInput): Promise<Saved> {
  return prisma.$transaction(async (tx) => {
    const mine = await tx.aiReport.findMany({ where: { userId }, select: { id: true, name: true } });
    const row = i.id === undefined ? undefined : mine.find((r) => r.id === i.id);
    if (i.id !== undefined && !row) return fail(`Report #${i.id} is not yours to change.`);
    // a change in part starts from what is kept — that one report, read here; one that cannot be read is replaced by what is given
    // (read for any change to one of the person's own: what it was goes to its history, to be put back)
    // (under the row's lock: two changes at once each start from what the other kept)
    if (row) await tx.$executeRaw`SELECT 1 FROM "AiReport" WHERE "id" = ${row.id} AND "userId" = ${userId} FOR UPDATE`;
    const before = row ? await tx.aiReport.findFirst({ where: { id: row.id, userId }, select: { name: true, about: true, spec: true } }) : null;
    const now = i.partial ? before : null;
    const kept = now ? readReportSpec(now.spec) : null;
    // the form's workbook: the one given, or the one of a report the person may run — copied in the database, its bytes never read here
    const given = i.form && "data" in i.form ? { name: i.form.name, size: i.form.data.length, data: i.form.data } : null;
    const wrong = given && formProblem(given);
    if (wrong) return fail(wrong);
    const copied = i.form && "copyOf" in i.form
      ? await tx.aiReportForm.findFirst({ where: { reportId: i.form.copyOf, report: theirs(userId) }, select: { reportId: true, name: true } })
      : null;
    if (i.form && !given && !copied) return fail("That report's form is not kept any more — attach the workbook again.");
    const form = given ?? copied;
    // a spec names a form only with its workbook: the one given now, or the one the report keeps
    const change: ReportSpec = { ...i.spec };
    if (form) change.form = { name: form.name };
    else delete change.form;
    const whole = kept ? mergeReportSpec(kept, change, i.partial?.remove) : change;
    const head = cleanReportHead({ name: i.name, about: i.about ?? now?.about, instruction: whole.instruction, fileName: whole.fileName, layout: whole.layout });
    if ("error" in head) return fail(head.error);
    const sheets = whole.sheets ?? [];
    const nothing = reportSpecProblem({ sheets, layout: head.layout, style: whole.style, form: whole.form });
    if (nothing) {
      // a change in part to a report that cannot be read as kept: said as that, not as a report with nothing in it
      return fail(row && i.partial && !kept && sheets.length === 0 ? `Report #${row.id} cannot be read as it is kept — ask the assistant to save it again with its sheets or its layout.` : nothing);
    }
    const spec: ReportSpec = {
      sheets,
      ...(whole.style ? { style: whole.style } : {}),
      ...(whole.period ? { period: whole.period } : {}),
      ...(head.fileName ? { fileName: head.fileName } : {}),
      ...(head.instruction ? { instruction: head.instruction } : {}),
      ...(head.layout ? { layout: head.layout } : {}),
      ...(whole.form ? { form: whole.form } : {}),
    };
    // one more form of the person's: within what they may keep
    if (form && !kept?.form && (await tx.aiReportForm.count({ where: { report: { userId } } })) >= REPORT_LIMITS.forms) {
      return fail(`That is ${REPORT_LIMITS.forms} saved forms — delete one first.`);
    }
    const clash = mine.find((r) => r.id !== i.id && sameReportName(r.name, head.name));
    if (clash && (row || !i.freeName)) return fail(`You already have a report called "${clash.name}" (#${clash.id}) — change that one, or pick another name.`);
    const name = clash ? freeName(head.name, mine.map((r) => r.name)) : head.name;
    const data = { name, about: head.about, spec: spec as unknown as Prisma.InputJsonValue, ...(i.shared === undefined ? {} : { shared: i.shared }) };
    if (!row && mine.length >= REPORT_LIMITS.perUser) return fail(`That is ${REPORT_LIMITS.perUser} saved reports — delete one first.`);
    // a report without a form keeps what it was before the change; a form's own history covers a report that keeps one
    const same = before && before.name === name && before.about === head.about && sameJson(before.spec, spec);
    if (row && before && !same && !readReportSpec(before.spec)?.form && !form) await keepReportVersion(tx, row.id, before, i.note ?? "Changed");
    const r = row ? await tx.aiReport.update({ where: { id: row.id }, data }) : await tx.aiReport.create({ data: { userId, ...data } });
    if (given) {
      // a workbook given for a report that keeps one: the one it replaces goes to the form's history, to be put back
      if (row) await keepFormVersion(tx, r.id, `Replaced by ${given.name}`, kept?.layout ?? "");
      await tx.aiReportForm.upsert({ where: { reportId: r.id }, create: { reportId: r.id, ...given }, update: { ...given, rev: { increment: 1 } } });
    }
    else if (copied) {
      await tx.$executeRaw`
        INSERT INTO "AiReportForm" ("reportId", "name", "size", "data")
        SELECT ${r.id}, "name", "size", "data" FROM "AiReportForm" WHERE "reportId" = ${copied.reportId}
        ON CONFLICT ("reportId") DO UPDATE SET "name" = EXCLUDED."name", "size" = EXCLUDED."size", "data" = EXCLUDED."data"`;
    }
    // a report replaced whole (it could not be read as kept) names no form any more: a workbook it had goes
    else if (row && !kept) await tx.aiReportForm.deleteMany({ where: { reportId: row.id } });
    return { ok: true as const, id: r.id, name: r.name, spec };
  });
}

/** The form a saved report keeps, as the template tools take a workbook —
 *  for a report the person may run (their own, or shared). */
export async function reportFormFor(userId: number, id: number): Promise<{ name: string; kind: "excel"; size: number; data: Uint8Array<ArrayBuffer> } | { error: string }> {
  const r = await prisma.aiReport.findFirst({ where: { id, ...theirs(userId) }, select: { name: true, form: { select: { name: true, size: true, data: true } } } });
  if (!r) return { error: `There is no saved report #${id} the person may run — list_reports has the ones there are.` };
  if (!r.form) return { error: `The saved report "${r.name}" (#${id}) keeps no form — a form is kept with save_report's form, from a workbook attached in the chat.` };
  return { name: r.form.name, kind: "excel", size: r.form.size, data: r.form.data };
}

/** The form's workbook as it is kept now goes to its history, under a note
 *  of what replaces it and with the filling map the report has for it
 *  (`layout`); the history keeps its last few. No-op for a report with no
 *  form. */
async function keepFormVersion(tx: Prisma.TransactionClient, reportId: number, note: string, layout: string): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO "AiReportFormVersion" ("reportId", "name", "size", "data", "note", "layout")
    SELECT "reportId", "name", "size", "data", ${formEditNote(note)}, ${layout} FROM "AiReportForm" WHERE "reportId" = ${reportId}`;
  await tx.$executeRaw`
    DELETE FROM "AiReportFormVersion" WHERE "reportId" = ${reportId} AND "id" NOT IN (
      SELECT "id" FROM "AiReportFormVersion" WHERE "reportId" = ${reportId} ORDER BY "id" DESC LIMIT ${FORM_EDIT_LIMITS.versions})`;
}

/** A report as it is kept now goes to its history under a note of what
 *  replaces it; the history keeps its last few. */
async function keepReportVersion(tx: Prisma.TransactionClient, reportId: number, was: { name: string; about: string; spec: Prisma.JsonValue }, note: string): Promise<void> {
  await tx.aiReportVersion.create({ data: { reportId, name: was.name, about: was.about, spec: was.spec as Prisma.InputJsonValue, note: formEditNote(note) } });
  await tx.$executeRaw`
    DELETE FROM "AiReportVersion" WHERE "reportId" = ${reportId} AND "id" NOT IN (
      SELECT "id" FROM "AiReportVersion" WHERE "reportId" = ${reportId} ORDER BY "id" DESC LIMIT ${FORM_EDIT_LIMITS.versions})`;
}

/** Put back one of the person's own reports (one without a form) as it was
 *  before its last change — its name, description and how it is made; that
 *  state leaves the history. What the undone change was, and how many more
 *  can be put back. */
export async function undoReportFor(userId: number, id: number): Promise<{ ok: true; note: string; undoable: number } | { ok: false; error: string }> {
  return prisma.$transaction(async (tx) => {
    const own = await tx.$queryRaw<{ id: number }[]>`SELECT "id" FROM "AiReport" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
    if (own.length === 0) return fail(`Report #${id} is not one of your own.`);
    const last = await tx.aiReportVersion.findFirst({ where: { reportId: id }, orderBy: { id: "desc" }, select: { id: true, name: true, about: true, spec: true, note: true } });
    if (!last) return fail("There is no earlier state of this report to put back.");
    // its name as it was — unless another report of theirs took it since
    const mine = await tx.aiReport.findMany({ where: { userId, id: { not: id } }, select: { id: true, name: true } });
    const clash = mine.find((r) => sameReportName(r.name, last.name));
    if (clash) return fail(`You have another report called "${clash.name}" (#${clash.id}) now — rename one of them first.`);
    await tx.aiReport.update({ where: { id }, data: { name: last.name, about: last.about, spec: last.spec as Prisma.InputJsonValue } });
    await tx.aiReportVersion.delete({ where: { id: last.id } });
    return { ok: true as const, note: last.note, undoable: await tx.aiReportVersion.count({ where: { reportId: id } }) };
  });
}

/** One of the person's OWN forms, its row locked for the transaction: the
 *  count of its changes and its report as kept — null when it is not theirs
 *  or keeps no form. */
async function lockOwnForm(tx: Prisma.TransactionClient, userId: number, id: number): Promise<{ rev: number; spec: ReportSpec | null } | null> {
  const rows = await tx.$queryRaw<{ rev: number; spec: unknown }[]>`
    SELECT f."rev", r."spec" FROM "AiReportForm" f JOIN "AiReport" r ON r."id" = f."reportId"
    WHERE f."reportId" = ${id} AND r."userId" = ${userId} FOR UPDATE OF f`;
  return rows[0] ? { rev: rows[0].rev, spec: readReportSpec(rows[0].spec) } : null;
}

/** One of the person's OWN forms as it is kept now, to change it: the
 *  workbook, and the count of its changes the change must still find. A
 *  shared form of someone else's is not theirs to change. */
export async function ownFormFor(userId: number, id: number): Promise<{ name: string; kind: "excel"; size: number; data: Uint8Array<ArrayBuffer>; rev: number; report: string } | { error: string }> {
  const r = await prisma.aiReport.findFirst({ where: { id, ...theirs(userId) }, select: { name: true, userId: true, user: { select: { name: true } }, form: { select: { name: true, size: true, data: true, rev: true } } } });
  if (!r) return { error: `There is no saved report #${id} the person may run — list_reports has the ones there are.` };
  if (!r.form) return { error: `The saved report "${r.name}" (#${id}) keeps no form to change.` };
  if (r.userId !== userId) return { error: `The form "${r.name}" (#${id}) is ${r.user.name}'s, shared with everyone — it is not the person's to change. They can keep a copy of their own (Keep a copy on the Reports pane), and change that.` };
  return { name: r.form.name, kind: "excel", size: r.form.size, data: r.form.data, rev: r.form.rev, report: r.name };
}

/** Keep one of the person's own forms as changed: the state it replaces goes
 *  to its history, and the change lands only on the state it was made from
 *  (`rev`) — never over a change made meanwhile. How many states can now be
 *  put back. */
export async function replaceFormFor(userId: number, id: number, i: { rev: number; data: Uint8Array<ArrayBuffer>; note: string }): Promise<{ ok: true; undoable: number } | { ok: false; error: string }> {
  return prisma.$transaction(async (tx) => {
    const own = await lockOwnForm(tx, userId, id);
    if (!own) return fail(`The form #${id} is not one of the person's own any more.`);
    if (own.rev !== i.rev) return fail(`The form #${id} was changed meanwhile — read it again (read_excel_template) and make the change on what it is now.`);
    await keepFormVersion(tx, id, i.note, own.spec?.layout ?? "");
    await tx.aiReportForm.update({ where: { reportId: id }, data: { data: i.data, size: i.data.length, rev: { increment: 1 } } });
    // the report reads as changed now (its card's time)
    await tx.aiReport.update({ where: { id }, data: { updatedAt: new Date() } });
    return { ok: true as const, undoable: await tx.aiReportFormVersion.count({ where: { reportId: id } }) };
  });
}

/** Put back the state one of the person's own forms had before its last
 *  change — the workbook, and the filling map the report had for it then,
 *  so a map rewritten for rows that moved goes back with them. That state
 *  leaves the history. What the undone change was, and how many more can be
 *  put back. */
export async function undoFormFor(userId: number, id: number): Promise<{ ok: true; note: string; undoable: number } | { ok: false; error: string }> {
  return prisma.$transaction(async (tx) => {
    const own = await lockOwnForm(tx, userId, id);
    if (!own) return fail(`The form #${id} is not one of your own.`);
    const last = await tx.aiReportFormVersion.findFirst({ where: { reportId: id }, orderBy: { id: "desc" }, select: { id: true, name: true, note: true, layout: true } });
    if (!last) return fail("There is no earlier state of this form to put back.");
    await tx.$executeRaw`
      UPDATE "AiReportForm" f SET "name" = v."name", "size" = v."size", "data" = v."data", "rev" = f."rev" + 1
      FROM "AiReportFormVersion" v WHERE v."id" = ${last.id} AND f."reportId" = ${id}`;
    await tx.aiReportFormVersion.delete({ where: { id: last.id } });
    // the report names its form and says how it is filled: both as they were with the workbook put back
    const { spec } = own;
    const back = spec && (spec.form?.name !== last.name || (spec.layout ?? "") !== last.layout);
    if (spec && back) {
      const next: ReportSpec = { ...spec, form: { name: last.name } };
      if (last.layout) next.layout = last.layout;
      else delete next.layout;
      await tx.aiReport.update({ where: { id }, data: { spec: next as unknown as Prisma.InputJsonValue } });
    } else await tx.aiReport.update({ where: { id }, data: { updatedAt: new Date() } });
    return { ok: true as const, note: last.note, undoable: await tx.aiReportFormVersion.count({ where: { reportId: id } }) };
  });
}

/** A saved report as the Reports pane shows it — beside the chat, or in its
 *  View — for someone who may run it (their own, or shared): how it is made,
 *  its form's workbook when it keeps one, whether it is theirs to change,
 *  and — for its owner alone — what can be put back: how many earlier
 *  states, and what the last change did (a form's own history for a report
 *  that keeps one). Null when there is no such report for them. */
export async function reportViewFor(userId: number, id: number): Promise<{ name: string; spec: ReportSpec; form: { name: string; data: Uint8Array<ArrayBuffer> } | null; mine: boolean; undoable: number; last: string | null } | null> {
  const r = await prisma.aiReport.findFirst({ where: { id, ...theirs(userId) }, select: { name: true, userId: true, spec: true, form: { select: { name: true, data: true } } } });
  const spec = r ? readReportSpec(r.spec) : null;
  if (!r || !spec) return null;
  const where = { reportId: id, report: { userId } };
  const notes = r.form
    ? await prisma.aiReportFormVersion.findMany({ where, orderBy: { id: "desc" }, take: FORM_EDIT_LIMITS.versions, select: { note: true } })
    : await prisma.aiReportVersion.findMany({ where, orderBy: { id: "desc" }, take: FORM_EDIT_LIMITS.versions, select: { note: true } });
  return { name: r.name, spec, form: r.form, mine: r.userId === userId, undoable: notes.length, last: notes[0]?.note ?? null };
}

/** Delete one of the person's own reports (its form goes with it) — true when one went. */
export async function deleteReportFor(userId: number, id: number): Promise<boolean> {
  const r = await prisma.aiReport.deleteMany({ where: { id, userId } });
  return r.count > 0;
}

type Changed = { ok: true; id: number; name: string } | { ok: false; error: string };
const changed = (r: Saved): Changed => (r.ok ? { ok: true, id: r.id, name: r.name } : r);

/** Rename one of the person's own reports, or change what it is for (left
 *  out: as it is) or the period it reads (null: as each sheet fixes it; left
 *  out: as it is) — the rest of it stays. */
export async function updateReportHeadFor(userId: number, id: number, i: { name: string; about?: string; period?: ReportPeriod | null }): Promise<Changed> {
  return changed(await saveReportFor(userId, {
    id, name: i.name, about: i.about, note: "Name, description or period changed",
    spec: { sheets: [], ...(i.period ? { period: i.period } : {}) },
    partial: { remove: i.period === null ? ["period"] : [] },
  }));
}

/** Share one of the person's own reports with everyone, or take it back —
 *  true when it was theirs. Whether they may share is the caller's check. */
export async function shareReportFor(userId: number, id: number, shared: boolean): Promise<boolean> {
  const r = await prisma.aiReport.updateMany({ where: { id, userId }, data: { shared } });
  return r.count > 0;
}

/** A copy of a report the person may run (their own or a shared one), kept as
 *  their own and unshared — theirs to change without touching the original. */
export async function copyReportFor(userId: number, id: number): Promise<Changed> {
  const r = await reportFor(userId, { id });
  if (!r) return { ok: false, error: `There is no saved report #${id} you may copy.` };
  return changed(await saveReportFor(userId, { name: r.name, about: r.about, spec: r.spec, freeName: true, ...(r.spec.form ? { form: { copyOf: r.id } } : {}) }));
}

/** Keep a ready-made report (lib/domain/reportIdeas.ts) as the person's own. */
export async function keepReportIdeaFor(userId: number, idea: ReportIdea): Promise<Changed> {
  return changed(await saveReportFor(userId, { name: idea.name, about: idea.about, spec: idea.spec, freeName: true }));
}
