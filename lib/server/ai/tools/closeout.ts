import "server-only";
import { prisma } from "@/lib/db";
import { hasPerm } from "@/lib/server/auth";
import { readCloseoutRows, restoreCloseoutRows, type CloseoutRowSnapshot } from "@/lib/server/rowSnapshots";
import { addCloseoutNote, deleteCloseoutEntry, deleteCloseoutNote, setCloseoutFgCode, setCloseoutMo, setCloseoutStatus, updateCloseoutEntry, updateCloseoutGroup, updateCloseoutNote } from "@/app/closeout/actions";
import { linePermKey } from "@/lib/domain/permissions";
import { CANCEL_NEEDS_NOTE, CLOSEOUT_STATUSES, isDoneStatus } from "@/lib/domain/closeout";
import { cancelRefused } from "@/lib/server/closeoutNotes";
import { cell } from "@/lib/domain/aiActions";
import { answerOf, formOf, type WriteTool } from "./types";

// The Close-out log for the assistant — the daily log of close-outs, kept by hand:
// a row's status and ERP MO, a correction, a note added or rewritten, a row
// deleted. Nothing here reads or writes the ERP — the office closes the MO there
// and ticks the row here. Each runs the tab's own action as the person (the line's Close-out
// permission); each is undone by putting the rows back exactly as they were,
// notes and the moment a row was closed included. Rows are found with query_database
// ("CloseoutEntry" by "id").

const TABS = ["closeout"] as const;
const day = (iso: string) => iso.slice(0, 10);
const rowLabel = (r: CloseoutRowSnapshot) => `#${r.id} ${day(r.date)} ${r.closeoutMo || "(no MO)"} ${r.product} ×${r.qty}`;
const NO_RIGHT = "You do not have the Close-out permission for these rows' line — the owner ticks it on Users & Permissions.";
const IDS = { type: "array", minItems: 1, maxItems: 200, items: { type: "integer", minimum: 1 }, description: "The rows' ids (\"CloseoutEntry\".\"id\")." } as const;
const STATUS = { type: "string", minLength: 1, maxLength: 40, description: `The status: ${CLOSEOUT_STATUSES.join(", ")} (or the plant's own wording).` } as const;

/** The rows, every one found and the person allowed on each one's line. */
async function rowsFor(ids: readonly number[], user: Parameters<typeof hasPerm>[0]): Promise<{ rows: CloseoutRowSnapshot[] } | { error: string }> {
  const rows = await readCloseoutRows([...new Set(ids)]);
  const found = new Set(rows.map((r) => r.id));
  const missing = ids.filter((i) => !found.has(i));
  if (missing.length > 0) return { error: `No Close-out row ${missing.slice(0, 10).map((i) => `#${i}`).join(", ")}.` };
  if (rows.some((r) => !hasPerm(user, linePermKey(r.line, "closeout")))) return { error: NO_RIGHT };
  return { rows };
}

/** The undo of any change to existing rows: those rows as they were. */
export const restoreUndo = (rows: CloseoutRowSnapshot[]) => ({ tool: "restore_closeout_rows", input: { rows: JSON.stringify(rows) } });

export const setCloseoutStatusTool: WriteTool<{ ids: number[]; status: string }> = {
  kind: "write",
  name: "set_closeout_status",
  title: "Set the status of Close-out rows",
  description: "Move the status of one or more Close-out log rows by hand, as the ✓ / ✗ on the row does (Done closes them now; a row Done already keeps the moment it was closed). Cancelled needs a note with the reason on the row first — add_closeout_note, then cancel. The app does not read the ERP: mark a row Done only once the person says the MO is closed there. A refusal says why — tell the person that reason as it is, and do not retry the same write.",
  area: "data",
  // a closing, or several rows at once, waits for the click
  risk: (i) => (i.ids.length > 3 || isDoneStatus(i.status) ? "high" : "low"),
  tabs: TABS,
  schema: { type: "object", properties: { ids: IDS, status: STATUS }, required: ["ids", "status"], additionalProperties: false },
  async describe(i, ctx) {
    const got = await rowsFor(i.ids, ctx.user);
    if ("error" in got) return got;
    const moving = got.rows.filter((r) => r.status !== i.status);
    if (moving.length === 0) return { error: `Every row is ${i.status} already.` };
    // the tab's rule, said before the card rather than after the click
    if (await cancelRefused(moving.map((r) => r.id), i.status, moving.map((r) => r.status))) return { error: CANCEL_NEEDS_NOTE };
    return {
      title: `${moving.length} Close-out row(s) → ${i.status}`,
      summary: `Set ${moving.length} Close-out row(s) to "${i.status}".`,
      changes: moving.map((r) => ({ label: rowLabel(r), before: r.status, after: i.status })),
      snapshot: got.rows,
    };
  },
  async execute(i) {
    const before = await readCloseoutRows(i.ids);
    const ids = before.filter((r) => r.status !== i.status).map((r) => r.id);
    const r = await setCloseoutStatus(formOf({ ids: ids.join(","), status: i.status }));
    return r.ok ? { ok: true, message: `${ids.length} row(s) set to ${i.status}.`, undo: restoreUndo(before) } : { ok: false, error: r.error };
  },
};

export const setCloseoutMoTool: WriteTool<{ ids: number[]; closeoutMo: string }> = {
  kind: "write",
  name: "set_closeout_mo",
  title: "Fill the ERP MO of Close-out rows",
  description: "Type the ERP's MO number onto one or more Close-out log rows — a row born from a closing waits for it, and the office types it by hand (the app does not read the ERP, so take the number from the person; never guess one). The row's notes keep who typed it.",
  area: "data",
  risk: (i) => (i.ids.length > 3 ? "high" : "low"),
  tabs: TABS,
  schema: { type: "object", properties: { ids: IDS, closeoutMo: { type: "string", minLength: 1, maxLength: 60, description: "the ERP's MO, e.g. SF01/MO/06234." } }, required: ["ids", "closeoutMo"], additionalProperties: false },
  parse: (r) => ({ ids: r.ids as number[], closeoutMo: String(r.closeoutMo).trim().toUpperCase() }),
  async describe(i, ctx) {
    const got = await rowsFor(i.ids, ctx.user);
    if ("error" in got) return got;
    const moving = got.rows.filter((r) => r.closeoutMo !== i.closeoutMo);
    if (moving.length === 0) return { error: `Every row has ${i.closeoutMo} already.` };
    return {
      title: `ERP MO ${i.closeoutMo} on ${moving.length} row(s)`,
      summary: `Put the ERP MO ${i.closeoutMo} on ${moving.length} Close-out row(s).`,
      changes: moving.map((r) => ({ label: rowLabel(r), before: cell(r.closeoutMo), after: i.closeoutMo })),
      snapshot: got.rows,
    };
  },
  async execute(i) {
    const before = await readCloseoutRows(i.ids);
    const r = await setCloseoutMo(formOf({ ids: i.ids.join(","), closeoutMo: i.closeoutMo }));
    return r.ok ? { ok: true, message: `MO ${i.closeoutMo} is on ${i.ids.length} row(s).`, undo: restoreUndo(before) } : { ok: false, error: r.error };
  },
};

interface UpdateInput {
  id: number;
  date?: string;
  soi?: string | null;
  product?: string;
  closeoutMo?: string;
  qty?: number;
  status?: string;
}

export const updateCloseoutEntryTool: WriteTool<UpdateInput> = {
  kind: "write",
  name: "update_closeout_entry",
  title: "Correct a close-out row",
  description: "Correct one Close-out log row: its day, SOI, product, ERP MO, quantity or status — only the fields given change. Cancelled needs a note with the reason first, as set_closeout_status does.",
  area: "data",
  risk: (i) => (i.qty !== undefined || (i.status !== undefined && isDoneStatus(i.status)) ? "high" : "low"),
  tabs: TABS,
  schema: {
    type: "object",
    properties: {
      id: { type: "integer", minimum: 1 },
      date: { type: "string", format: "date" },
      soi: { type: ["string", "null"], maxLength: 40 },
      product: { type: "string", minLength: 1, maxLength: 60 },
      closeoutMo: { type: "string", maxLength: 60 },
      qty: { type: "number", minimum: 0, maximum: 1000000 },
      status: STATUS,
    },
    required: ["id"],
    additionalProperties: false,
  },
  async describe(i, ctx) {
    const got = await rowsFor([i.id], ctx.user);
    if ("error" in got) return got;
    const r = got.rows[0];
    const next = merged(r, i);
    const changes = [
      ["Day", day(r.date), next.date],
      ["SOI", r.soi ?? "", next.soi ?? ""],
      ["Product", r.product, next.product],
      ["ERP MO", r.closeoutMo, next.closeoutMo],
      ["Qty", String(r.qty), String(next.qty)],
      ["Status", r.status, next.status],
    ].filter(([, a, b]) => a !== b).map(([label, a, b]) => ({ label: `#${r.id} ${label}`, before: cell(a), after: cell(b) }));
    if (changes.length === 0) return { error: `Row #${r.id} reads so already.` };
    return { title: `Correct Close-out row #${r.id}`, summary: `Correct Close-out row ${rowLabel(r)}: ${changes.map((c) => `${c.label.replace(/^#\d+ /, "")} ${c.before} → ${c.after}`).join("; ")}.`, changes, snapshot: got.rows };
  },
  async execute(i) {
    const before = await readCloseoutRows([i.id]);
    if (before.length === 0) return { ok: false, error: `No Close-out row #${i.id}.` };
    const n = merged(before[0], i);
    const r = await updateCloseoutEntry(formOf({ id: i.id, date: n.date, soi: n.soi ?? "", product: n.product, closeoutMo: n.closeoutMo, qty: n.qty, status: n.status }));
    return r.ok ? { ok: true, message: `Row #${i.id} corrected.`, undo: restoreUndo(before) } : { ok: false, error: r.error };
  },
};

function merged(r: CloseoutRowSnapshot, i: UpdateInput) {
  return {
    date: i.date ?? day(r.date),
    soi: i.soi === undefined ? r.soi : i.soi?.trim().toUpperCase() || null,
    product: i.product?.trim() ?? r.product,
    closeoutMo: i.closeoutMo === undefined ? r.closeoutMo : i.closeoutMo.trim().toUpperCase(),
    qty: i.qty ?? r.qty,
    status: i.status?.trim() ?? r.status,
  };
}

export const addCloseoutNoteTool: WriteTool<{ id: number; text: string }> = {
  kind: "write",
  name: "add_closeout_note",
  title: "Add a note to a close-out row",
  description: "Add one note to a close-out log row (it keeps its time and author) — the reason a row waits or was cancelled, what the ERP said.",
  area: "data",
  risk: "low",
  tabs: TABS,
  schema: { type: "object", properties: { id: { type: "integer", minimum: 1 }, text: { type: "string", minLength: 1, maxLength: 1000 } }, required: ["id", "text"], additionalProperties: false },
  async describe(i, ctx) {
    const got = await rowsFor([i.id], ctx.user);
    if ("error" in got) return got;
    const r = got.rows[0];
    return { title: `Note on Close-out row #${r.id}`, summary: `Add the note "${i.text}" to Close-out row ${rowLabel(r)}.`, changes: [{ label: rowLabel(r), before: `${r.notes.length} note(s)`, after: `+ "${i.text}"` }], snapshot: got.rows };
  },
  async execute(i) {
    const r = await addCloseoutNote(formOf({ id: i.id, text: i.text }));
    if (!r.ok || !r.id) return { ok: false, error: r.error ?? "The note was not added." };
    return { ok: true, message: `Note added to row #${i.id}.`, undo: { tool: "delete_closeout_note", input: { noteId: r.id } } };
  },
};

export const updateCloseoutNoteTool: WriteTool<{ noteId: number; text: string }> = {
  kind: "write",
  name: "update_closeout_note",
  title: "Rewrite a note of a close-out row",
  description: "Rewrite the text of one note of a close-out log row (\"CloseoutNote\".\"id\"); the note keeps its time and author.",
  area: "data",
  risk: "low",
  tabs: TABS,
  schema: { type: "object", properties: { noteId: { type: "integer", minimum: 1 }, text: { type: "string", minLength: 1, maxLength: 1000 } }, required: ["noteId", "text"], additionalProperties: false },
  async describe(i, ctx) {
    const note = await prisma.closeoutNote.findUnique({ where: { id: i.noteId }, select: { entryId: true, text: true } });
    if (!note) return { error: `No Close-out note #${i.noteId}.` };
    const got = await rowsFor([note.entryId], ctx.user);
    if ("error" in got) return got;
    return { title: `Rewrite a note of Close-out row #${note.entryId}`, summary: `Rewrite the note "${note.text}" of Close-out row ${rowLabel(got.rows[0])} to "${i.text}".`, changes: [{ label: rowLabel(got.rows[0]), before: `"${note.text}"`, after: `"${i.text}"` }], snapshot: got.rows };
  },
  async execute(i) {
    const note = await prisma.closeoutNote.findUnique({ where: { id: i.noteId }, select: { entryId: true } });
    if (!note) return { ok: false, error: `No Close-out note #${i.noteId}.` };
    const before = await readCloseoutRows([note.entryId]);
    const r = await updateCloseoutNote(formOf({ noteId: i.noteId, text: i.text }));
    return r.ok ? { ok: true, message: `Note #${i.noteId} rewritten.`, undo: restoreUndo(before) } : { ok: false, error: r.error };
  },
};

export const deleteCloseoutNoteTool: WriteTool<{ noteId: number }> = {
  kind: "write",
  name: "delete_closeout_note",
  title: "Delete a note of a close-out row",
  description: "Delete one note of a close-out log row (\"CloseoutNote\".\"id\"); the row and its other notes stay.",
  area: "data",
  risk: "destructive",
  tabs: TABS,
  schema: { type: "object", properties: { noteId: { type: "integer", minimum: 1 } }, required: ["noteId"], additionalProperties: false },
  async describe(i, ctx) {
    const note = await prisma.closeoutNote.findUnique({ where: { id: i.noteId }, select: { entryId: true, text: true } });
    if (!note) return { error: `No Close-out note #${i.noteId}.` };
    const got = await rowsFor([note.entryId], ctx.user);
    if ("error" in got) return got;
    return { title: `Delete a note of Close-out row #${note.entryId}`, summary: `Delete the note "${note.text}" of Close-out row ${rowLabel(got.rows[0])}.`, changes: [{ label: rowLabel(got.rows[0]), before: `"${note.text}"`, after: "deleted" }], snapshot: got.rows };
  },
  async execute(i) {
    const note = await prisma.closeoutNote.findUnique({ where: { id: i.noteId }, select: { entryId: true } });
    if (!note) return { ok: false, error: `No Close-out note #${i.noteId}.` };
    const before = await readCloseoutRows([note.entryId]);
    const r = await deleteCloseoutNote(formOf({ noteId: i.noteId }));
    return r.ok ? { ok: true, message: "Note deleted.", undo: restoreUndo(before) } : { ok: false, error: r.error };
  },
};

export const deleteCloseoutEntriesTool: WriteTool<{ ids: number[] }> = {
  kind: "write",
  name: "delete_closeout_entries",
  title: "Delete Close-out rows",
  description: "Delete rows of the Close-out log, with their notes. The assistant's record keeps every column, and Undo puts them back under their own ids.",
  area: "data",
  risk: "destructive",
  tabs: TABS,
  schema: { type: "object", properties: { ids: IDS }, required: ["ids"], additionalProperties: false },
  async describe(i, ctx) {
    const got = await rowsFor(i.ids, ctx.user);
    if ("error" in got) return got;
    return {
      title: `Delete ${got.rows.length} Close-out row(s)`,
      summary: `Delete ${got.rows.length} row(s) of the Close-out log${got.rows.some((r) => r.notes.length) ? ", with their notes" : ""}.`,
      changes: got.rows.map((r) => ({ label: rowLabel(r), before: `${r.status}${r.notes.length ? ` · ${r.notes.length} note(s)` : ""}`, after: "deleted" })),
      snapshot: got.rows,
    };
  },
  async execute(i) {
    const before = await readCloseoutRows(i.ids);
    const deleted: CloseoutRowSnapshot[] = [];
    for (const r of before) {
      const res = await answerOf(() => deleteCloseoutEntry(formOf({ id: r.id })));
      if (!res.ok) {
        // what was deleted stays deleted — recorded, with its undo, and the
        // message says where it stopped
        if (deleted.length === 0) return { ok: false, error: res.error ?? "Refused." };
        return { ok: true, message: `Deleted ${deleted.length} of ${before.length} row(s) — stopped at #${r.id}: ${res.error ?? "refused"}.`, undo: restoreUndo(deleted) };
      }
      deleted.push(r);
    }
    return { ok: true, message: `${deleted.length} row(s) deleted.`, undo: restoreUndo(deleted) };
  },
};

/** The undo of every Close-out change above — never offered to the model. */
export const restoreCloseoutRowsTool: WriteTool<{ rows: string }> = {
  kind: "write",
  name: "restore_closeout_rows",
  internal: true,
  title: "Put Close-out rows back",
  description: "Put Close-out log rows back exactly as they were before a change, notes included (the undo of a close-out change).",
  area: "data",
  risk: "low",
  tabs: TABS,
  schema: { type: "object", properties: { rows: { type: "string", maxLength: 2_000_000 } }, required: ["rows"], additionalProperties: false },
  parse: (r) => (snapshotRows(r.rows) ? { rows: String(r.rows) } : "The rows to put back cannot be read."),
  async describe(i, ctx) {
    const back = snapshotRows(i.rows)! as CloseoutRowSnapshot[];
    if (back.some((r) => !hasPerm(ctx.user, linePermKey(r.line, "closeout")))) return { error: NO_RIGHT };
    const now = await readCloseoutRows(back.map((r) => r.id));
    return {
      title: `Put ${back.length} Close-out row(s) back`,
      summary: `Put ${back.length} Close-out row(s) back as they were.`,
      changes: back.map((r) => ({ label: rowLabel(r), before: now.some((n) => n.id === r.id) ? "changed" : "deleted", after: "as it was" })),
      snapshot: now,
    };
  },
  async execute(i) {
    const r = await restoreCloseoutRows(snapshotRows(i.rows)! as CloseoutRowSnapshot[]);
    return r.ok ? { ok: true, message: "The Close-out rows are back as they were." } : { ok: false, error: r.error };
  },
};

/** A snapshot's rows out of their JSON — each with its id — or null. */
export function snapshotRows(raw: unknown): { id: number }[] | null {
  try {
    const v = JSON.parse(String(raw));
    return Array.isArray(v) && v.length > 0 && v.every((r) => r && typeof r === "object" && Number.isInteger((r as { id?: unknown }).id)) ? (v as { id: number }[]) : null;
  } catch {
    return null;
  }
}

export const setCloseoutFgCodeTool: WriteTool<{ ids: number[]; fgCode: string }> = {
  kind: "write",
  name: "set_closeout_fg_code",
  title: "Set the FG-CODE of Close-out rows",
  description: "Type the FG-CODE on one or more Close-out log rows, as the tab's FG cell does — a code the app guessed from an earlier row of the SOI becomes a typed one.",
  area: "data",
  risk: "low",
  tabs: TABS,
  schema: { type: "object", properties: { ids: IDS, fgCode: { type: "string", minLength: 1, maxLength: 40, description: "The FG-CODE, e.g. FB-022-12011E16M13." } }, required: ["ids", "fgCode"], additionalProperties: false },
  parse: (r) => ({ ids: [...new Set(r.ids as number[])], fgCode: String(r.fgCode).replace(/[\r\n]+/g, " ").trim().toUpperCase() }),
  async describe(i, ctx) {
    const got = await rowsFor(i.ids, ctx.user);
    if ("error" in got) return got;
    const moving = got.rows.filter((r) => r.fgCode !== i.fgCode || r.fgGuessed);
    if (moving.length === 0) return { error: `Every row has ${i.fgCode} typed already.` };
    return {
      title: `FG-CODE ${i.fgCode} on ${moving.length} row(s)`,
      summary: `Put the FG-CODE ${i.fgCode} on ${moving.length} Close-out row(s).`,
      changes: moving.map((r) => ({ label: rowLabel(r), before: `${cell(r.fgCode)}${r.fgGuessed ? " (guessed)" : ""}`, after: i.fgCode })),
      snapshot: got.rows,
    };
  },
  async execute(i) {
    const before = await readCloseoutRows(i.ids);
    const moving = before.filter((r) => r.fgCode !== i.fgCode || r.fgGuessed);
    let done = 0;
    for (const r of moving) {
      const res = await answerOf(() => setCloseoutFgCode(formOf({ id: r.id, fgCode: i.fgCode })));
      if (!res.ok) {
        if (done === 0) return { ok: false, error: res.error ?? "Refused." };
        return { ok: true, message: `FG-CODE on ${done} of ${moving.length} row(s) — stopped at #${r.id}: ${res.error ?? "refused"}.`, undo: restoreUndo(before) };
      }
      done += 1;
    }
    return { ok: true, message: `FG-CODE ${i.fgCode} is on ${done} row(s).`, undo: restoreUndo(before) };
  },
};

interface GroupInput {
  ids: number[];
  soi?: string | null;
  product?: string;
  closeoutMo?: string;
  status?: string;
}

type GroupField = "soi" | "product" | "closeoutMo" | "status";
const GROUP_FIELDS: { k: GroupField; label: string }[] = [{ k: "soi", label: "SOI" }, { k: "product", label: "Product" }, { k: "closeoutMo", label: "ERP MO" }, { k: "status", label: "Status" }];

/** The four values the head writes to every row: as given, else the one the rows share. */
function groupValues(rows: readonly CloseoutRowSnapshot[], i: GroupInput): Record<GroupField, string | null> | { error: string } {
  const out = {} as Record<GroupField, string | null>;
  for (const { k, label } of GROUP_FIELDS) {
    if (i[k] !== undefined) {
      const v = i[k] === null ? "" : String(i[k]).replace(/[\r\n]+/g, " ").trim();
      out[k] = k === "soi" ? v.toUpperCase() || null : k === "closeoutMo" ? v.toUpperCase() : v;
      continue;
    }
    const seen = [...new Set(rows.map((r) => r[k] ?? ""))];
    if (seen.length > 1) return { error: `The rows differ in ${label} (${seen.slice(0, 4).map((x) => x || "—").join(", ")}) — the head writes one to all of them, so say which.` };
    out[k] = k === "soi" ? seen[0] || null : seen[0];
  }
  if (!out.product) return { error: "The product cannot be empty (Tank, Top Cover, …)." };
  if (!out.status) return { error: "The status cannot be empty." };
  if (!out.closeoutMo && rows.some((r) => r.ledgerId === null)) return { error: "Typed rows need their ERP MO number." };
  return out;
}

export const updateCloseoutGroupTool: WriteTool<GroupInput> = {
  kind: "write",
  name: "update_closeout_group",
  title: "Edit a merged Close-out line",
  description:
    "A merged Close-out line's head, edited as the tab does: the SOI, product, ERP MO and status land on EVERY row of the line; each row keeps its own day and quantity. A field not given must read the same on every row — it is written to all of them. Undo puts the rows back.",
  area: "data",
  risk: (i) => (i.ids.length > 3 || (i.status !== undefined && isDoneStatus(i.status)) ? "high" : "low"),
  tabs: TABS,
  schema: {
    type: "object",
    properties: { ids: IDS, soi: { type: ["string", "null"], maxLength: 40 }, product: { type: "string", minLength: 1, maxLength: 60 }, closeoutMo: { type: "string", maxLength: 60 }, status: STATUS },
    required: ["ids"],
    additionalProperties: false,
  },
  parse(r) {
    const i = r as unknown as GroupInput;
    if (GROUP_FIELDS.every(({ k }) => i[k] === undefined)) return "Say what changes on the line.";
    return { ...i, ids: [...new Set(i.ids)] };
  },
  async describe(i, ctx) {
    const got = await rowsFor(i.ids, ctx.user);
    if ("error" in got) return got;
    const v = groupValues(got.rows, i);
    if ("error" in v) return v;
    const changes = got.rows.flatMap((r) =>
      GROUP_FIELDS.filter(({ k }) => (r[k] ?? null) !== (v[k] ?? null)).map(({ k, label }) => ({ label: `${rowLabel(r)} · ${label}`, before: cell(r[k]), after: cell(v[k]) })),
    );
    if (changes.length === 0) return { error: "The line reads so already." };
    return {
      title: `Edit a merged Close-out line of ${got.rows.length} row(s)`,
      summary: `On ${got.rows.length} Close-out row(s): ${GROUP_FIELDS.filter(({ k }) => i[k] !== undefined).map(({ k, label }) => `${label} → ${cell(v[k])}`).join("; ")}.`,
      changes,
      snapshot: got.rows,
    };
  },
  async execute(i) {
    const before = await readCloseoutRows(i.ids);
    const v = groupValues(before, i);
    if ("error" in v) return { ok: false, error: v.error };
    const r = await updateCloseoutGroup(formOf({ ids: i.ids.join(","), soi: v.soi ?? "", product: v.product, closeoutMo: v.closeoutMo, status: v.status }));
    return r.ok ? { ok: true, message: `${before.length} Close-out row(s) edited.`, undo: restoreUndo(before) } : { ok: false, error: r.error };
  },
};

export const CLOSEOUT_TOOLS = [
  setCloseoutStatusTool,
  setCloseoutMoTool,
  setCloseoutFgCodeTool,
  updateCloseoutEntryTool,
  updateCloseoutGroupTool,
  addCloseoutNoteTool,
  updateCloseoutNoteTool,
  deleteCloseoutNoteTool,
  deleteCloseoutEntriesTool,
  restoreCloseoutRowsTool,
] as const;
