// A row of the audit log as a person reads it: who did what, when, and what
// each changed field was before and after. The log itself is written by the
// database (the audit_rows trigger, prisma/migrations/…_audit_log); this turns
// its rows into sentences. Pure.

import { AI_ACTION_DONE_WORDS } from "@/lib/domain/aiActions";
import { deptLabel } from "./terms";
import { MO_AT_START, trackRowChanges, trackRowReason, trackRowSentence } from "@/lib/tracking/recordingLog";
import { isProductLine, type ProductLine } from "./lines";
import { formatDate, formatDateTime, formatQty } from "./format";

export type AuditAction = "insert" | "update" | "delete";

/** A row of the log, as the server hands it to a screen. */
export interface AuditRow {
  id: number;
  atISO: string;
  table: string;
  rowId: string;
  action: AuditAction;
  actorName: string | null;
  via: string | null;
  subject: string | null;
  changed: string[];
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  /** Why, when the app was told (AuditLog.reason); null: none given. */
  reason?: string | null;
  /** The product line the row is on (AuditLog.line); null: none or all. */
  line?: string | null;
  /** A deleted row the asking account may put back, and that is still gone. */
  restorable?: boolean;
}

/** One changed field: its name, and its value before and after. */
export interface AuditChange {
  label: string;
  from: string;
  to: string;
}

/** A row of the log as the history lists it. */
export interface AuditLine {
  id: number;
  atISO: string;
  /** Who did it: a person, the app itself ("The app's clock") for its own
   *  jobs, or "Not named" for a write made outside the app. */
  who: string;
  /** The assistant did it for the person. */
  byAssistant: boolean;
  what: string;
  tone: "add" | "edit" | "remove";
  changes: AuditChange[];
  /** What the row is: "Order", "Daily log record" … */
  kind: string;
  /** What it is about: an order's MO, an account's email — "" when the log names none. */
  subject: string;
  /** Why it was done, "" when no reason was given. */
  reason: string;
  /** The product line it is on, null when none (or all). */
  line: ProductLine | null;
  /** A deleted row that may be put back (see AuditRow). */
  restorable: boolean;
  /** The order, the code or the sales order the row is about, when it is
   *  about one — what its link opens on the Plan Tracker (one of the three:
   *  the narrowest the row names). Null for an account, a setting, a rule. */
  order: { mo?: string; bom?: string; soi?: string } | null;
}

/** The tables the log is kept for, as a person calls their rows. Roles were
 *  removed from the app: "Role" (and an account's roleId, below) stay named
 *  so the lines the log kept on them still read. */
export const AUDIT_TABLE_LABEL: Record<string, string> = {
  HandoverEntry: "Daily log record",
  MasterOrder: "Order",
  CloseoutEntry: "Closing row",
  CloseoutNote: "Closing note",
  ReturnEntry: "Return",
  User: "Account",
  Role: "Role",
  Settings: "Settings",
  Machine: "Machine",
  WorkerMachine: "Machine crew",
  AiAction: "AI action",
  PushDevice: "Phone that gets notices",
  AssistantSetup: "Assistant's limit",
  TrackRow: "Recorded row",
  TrackRecording: "Recording's paper",
  FeatureFlag: "Feature flag",
  LibModel: "Library model",
  LibCutPart: "Library cut part",
  LibGap: "Library gap",
  LibLaserCutParam: "Laser cut parameter",
  LibComponent: "Component",
  LibMtrItem: "MTR item",
  LibBomRoute: "Paper BoM correction",
  LibRouting: "Routing step",
  CutProgram: "Cutting program",
  PaperForm: "Paper form",
  PaperFormCode: "Paper form code",
  PlantDept: "Department",
  PlantDeptPaper: "Expected paper",
  LineTarget: "Line daily target",
  Target: "Target",
  LibFinRate: "Fin machine rate",
  MachineDowntime: "Machine stop",
  ShiftEntry: "Attendance row",
  DeptDayHours: "Department day hours",
  MoMaterialSpec: "Material per unit",
  Worker: "Worker",
  // the old chat's settings and allowances (dropped 13-12, #593): their lines stay in the history
  AiSettings: "AI settings",
  AiAccess: "AI allowance",
  AppState: "App state",
  ApiToken: "API token",
  ReportCopy: "Report export (reviewed copy)", // the report copies (#784) left with #802: their exports stay in the history
  ReportExport: "Report export",
  ReportDef: "Report definition",
  AssistantKept: "Kept by the assistant",
  CardList: "What a card holds",
  DeptAsk: "Asked of a department",
  FastActionCell: "Fast Action Meeting sheet",
  MachineQueue: "Machine's queue", MachineDayPlan: "Machine plan of a day",
  QualityAccepted: "Data quality finding accepted",
  ViewSetting: "Screen look (table view, colour limits)",
  Request: "Request (its screen left the app 22-12, #1252)",
  CapItem: "Capacity item",
  CapStep: "Capacity step",
  CapLabour: "Capacity labour",
  CapScenario: "Capacity scenario",
  CutPlan: "Cutting plan",
  CutPlanLine: "Cutting plan lines",
  PartRecord: "Part cut",
  Plan: "Weekly plan",
};

/** A column's name on screen, where the column's own name is not it. */
const FIELD_LABEL: Record<string, string> = {
  mo: "MO", bom: "BOM", bomRaw: "BOM as typed", soi: "SOI", qty: "Qty", dept: "Department", item: "Component", date: "Date",
  planNo: "Weekly plan", machineId: "Machine", note: "Note", source: "Source", createdBy: "Recorded by",
  planQty: "Order qty", pendingPlanQty: "Qty held from an import", status: "Status", urgent: "Urgent", priority: "Priority",
  holdAt: "On hold since", holdNote: "Hold reason", holdBy: "Held by", colorRal: "Colour (RAL)", crcSize: "CRC size", sfm: "SFM", fins: "Fins",
  kva: "KVA", fgCode: "FG code", customer: "Customer", remarks: "Remarks", materialsRemarks: "Materials remarks", months: "Plan months",
  excludedItems: "Components not needed", includedItems: "Components added", closedAt: "Closed", autoCloseOff: "Auto-close off",
  closeoutMo: "ERP MO", orderMo: "Parent MO", orderItem: "Parent component", product: "Product", doneAt: "Closed on the ERP", recordedBy: "Recorded by",
  fromDept: "From", toDept: "To", reason: "Reason", text: "Note", email: "Email", name: "Name", perms: "Permissions", hiddenTabs: "Hidden screens",
  ledgerId: "Daily log record no.", splitFromId: "Split from row", skidOfId: "Skid base of row", aiRing: "AI ring", aiRingLook: "AI ring look", aiHeadTools: "AI head tools", fgGuessed: "FG code guessed", line: "Line",
  isAdmin: "Admin", isOwner: "Owner", active: "Active", roleId: "Role", passwordHash: "Password", avatarUrl: "Photo", mbKind: "Made as",
  workCenterId: "Work centre", siteId: "Place", center: "Kind of work", planCode: "Plan code", thkMinMm: "Thinnest (mm)", thkMaxMm: "Thickest (mm)", cutSpeedPct: "Cutting speed (%)",
  productLines: "Lines", workerId: "Worker", main: "Main machine", setBy: "Set by", sortOrder: "Order", code: "Code",
  state: "State", userIds: "Accounts", key: "Flag",
  shift: "Shift", nightRecordUntil: "Night shift recorded until", recordWindows: "Recording windows",
  empId: "Worker ID", jobTitle: "Job title", stamp: "Stamp", depts: "Sections", vacationUntil: "On vacation until", usualShift: "Usual shift",
  enabled: "On", chatModel: "Chat model", chatEffort: "Chat effort", fileModel: "File model", autoModel: "Automations model",
  autoEffort: "Automations effort", monthlyUsd: "Monthly cap (USD)", dailyUsd: "Daily cap (USD)", maxCalls: "Steps per question",
  chatKeepDays: "Chats kept (days)", updatedBy: "Changed by", apiKeyEnc: "API key", dbPassword: "Database password", pushPublic: "Notices key", pushPrivate: "Notices secret key", endpoint: "Phone address", p256dh: "Phone key", auth: "Phone secret", tickSecretHash: "Clock secret",
  lines: "Lines", onMachines: "Lines put on a machine", orders: "Orders", ovenDays: "Oven days", startDate: "Start",
  hint: "Token (last 4)", expiresAt: "Valid until", revokedAt: "Revoked",
};

const words = (col: string) => col.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const fieldLabel = (col: string) => FIELD_LABEL[col] ?? words(col);

/** A moment as the log keeps it — text, in UTC, with or without its zone — with its zone. */
export const auditMoment = (v: string) => (/[Z+]/.test(v.slice(19)) ? v : `${v}Z`);

/** A stored value as a person reads it. */
function show(col: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return formatQty(v);
  if (typeof v === "string") {
    if (col === "dept" || col === "fromDept" || col === "toDept") return deptLabel(v);
    if (col === "shift" || col === "usualShift") return v === "S11" ? "Night" : v === "S9" ? "Day" : v;
    // a day (stored at midnight) reads as a day; a moment, with its time
    if (/^\d{4}-\d{2}-\d{2}T00:00:00(\.0+)?(Z|\+00:00)?$/.test(v)) return formatDate(v.slice(0, 10));
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return formatDateTime(auditMoment(v));
    return v;
  }
  return JSON.stringify(v);
}

const str = (r: Record<string, unknown> | null, k: string) => (r && typeof r[k] === "string" ? (r[k] as string) : "");
const num = (r: Record<string, unknown> | null, k: string) => (r && typeof r[k] === "number" ? (r[k] as number) : 0);

/** The pieces of a ledger row, in words: "3 × TN at Welding". */
function pieces(r: Record<string, unknown> | null): string {
  return `${formatQty(Math.abs(num(r, "qty")))} × ${str(r, "item")} at ${deptLabel(str(r, "dept"))}`;
}

/** `via` of a row written back from the log (a deleted row restored). */
export const VIA_RESTORE = "restore";

/** The tables whose deleted rows the log can put back: the Closing page's. An
 *  account and the settings are not: they are made again on their own pages.
 *  Nor are the old app's tables (the Daily log's records, the Orders
 *  Registry's orders — retired 09 Dec 2026, DATA-13): nothing reads them as
 *  the source any more, so a row put back there would change no screen. */
export const RESTORE_TABLES: readonly string[] = ["CloseoutEntry", "CloseoutNote"];

/** The old app's tables whose deleted rows the log once put back. */
const RETIRED_RESTORE_TABLES: readonly string[] = ["HandoverEntry", "MasterOrder"];

/** Why a deleted row is not put back from the log — null when it may be. */
export function restoreRefusal(table: string, before: Record<string, unknown> | null): string | null {
  if (RETIRED_RESTORE_TABLES.includes(table)) return "This row is the old app's (retired 09 Dec 2026) — it is no longer put back: record it again through the app's API (papers, plan orders).";
  if (!RESTORE_TABLES.includes(table) || !before) return "This row cannot be put back from the history.";
  return null;
}

/** A column of a table as its rows are written: its name and whether it holds a moment. */
export interface RestoreField {
  name: string;
  date: boolean;
  /** A JSON column: an empty one is left to the column's own default. */
  json?: boolean;
}

/** A logged row as it is written back: the table's own columns only (one
 *  dropped since is left out), a moment as a Date — the log keeps it as text,
 *  in UTC with no zone. Pure. */
export function restoreData(fields: readonly RestoreField[], before: Record<string, unknown>): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const f of fields) {
    if (!(f.name in before)) continue;
    const v = before[f.name];
    if (f.json && v === null) continue;
    data[f.name] = f.date && typeof v === "string" ? new Date(auditMoment(v)) : v;
  }
  return data;
}

/** A label inside a sentence: its words in lower case, an acronym kept ("AI settings" → "AI settings"). */
const inSentence = (label: string) => label.replace(/\b[A-Z][a-z]+\b|^[A-Z]\b/g, (w) => w.toLowerCase());

/** What happened, in one sentence without who or when. */
function sentence(r: AuditRow): string {
  const row = r.after ?? r.before;
  const thing = AUDIT_TABLE_LABEL[r.table] ?? words(r.table);
  if (r.table === "TrackRow") return trackRowSentence(r);
  if (r.action === "insert" && r.via === VIA_RESTORE) {
    if (r.table === "HandoverEntry") return `Put back the record of ${pieces(row)} (${show("date", row?.date)})`;
    if (r.table === "MasterOrder") return "Put the order back";
    if (r.table === "CloseoutEntry") return `Put back the Closing row — ${str(row, "product")} × ${formatQty(num(row, "qty"))}`;
    return `Put back ${thing === "Closing note" ? "a closing note" : `the ${thing.toLowerCase()}`}${str(row, "text") ? `: “${str(row, "text").slice(0, 120)}”` : ""}`;
  }
  if (r.table === "HandoverEntry") {
    if (r.action === "insert") return num(row, "qty") < 0 ? `Took back ${pieces(row)}` : `Recorded ${pieces(row)}`;
    if (r.action === "delete") return `Deleted the record of ${pieces(row)} (${show("date", row?.date)})`;
    return `Changed the record of ${pieces(r.before)}`;
  }
  if (r.table === "MasterOrder") {
    if (r.action === "insert") return `Added the order — ${formatQty(num(row, "planQty"))} pcs`;
    if (r.action === "delete") return "Deleted the order";
    if (r.changed.includes("status")) return str(r.after, "status") === "closed" ? "Closed the order" : "Reopened the order";
    if (r.changed.includes("holdAt")) return r.after?.holdAt ? "Put the order on hold" : "Released the order from hold";
    return "Changed the order";
  }
  if (r.table === "CloseoutEntry") {
    const of = `${str(row, "product")} × ${formatQty(num(row, "qty"))}`;
    if (r.action === "insert") return `Added the Closing row — ${of}`;
    if (r.action === "delete") return `Deleted the Closing row — ${of}`;
    return `Changed the Closing row — ${of}`;
  }
  if (r.table === "CloseoutNote") {
    const text = str(row, "text");
    return `${r.action === "insert" ? "Added" : r.action === "delete" ? "Deleted" : "Rewrote"} a closing note${text ? `: “${text.length > 120 ? `${text.slice(0, 120)}…` : text}”` : ""}`;
  }
  if (r.table === "ReturnEntry") {
    const of = `${formatQty(num(row, "qty"))} × ${str(row, "item")} from ${deptLabel(str(row, "fromDept"))} to ${deptLabel(str(row, "toDept"))}`;
    if (r.action === "insert") return `Returned ${of}`;
    if (r.action === "delete") return `Took the return back — ${of}`;
    if (r.changed.includes("status")) return str(r.after, "status") === "resolved" ? `Re-delivered the return — ${of}` : `Reopened the return — ${of}`;
    return `Changed the return — ${of}`;
  }
  if (r.table === "AiAction") {
    const title = str(row, "title") || "a change";
    if (r.action === "insert") return `Proposed: ${title}`;
    if (r.action === "update" && r.changed.includes("status")) {
      const s = str(r.after, "status");
      return `${(AI_ACTION_DONE_WORDS as Record<string, string>)[s] ?? "Changed"}: ${title}`;
    }
  }
  const named = r.subject ? ` ${r.subject}` : "";
  return `${r.action === "insert" ? "Added" : r.action === "delete" ? "Deleted" : "Changed"} the ${inSentence(thing)}${named}`;
}

/** An update's changed fields, each before and after; a secret one (a
 *  password) only by its name — the log never holds its value. */
function changesOf(r: AuditRow): AuditChange[] {
  if (r.action !== "update") return [];
  if (r.table === "TrackRow") return trackRowChanges(r);
  return r.changed.map((col) => {
    const kept = (r.before && col in r.before) || (r.after && col in r.after);
    return kept
      ? { label: fieldLabel(col), from: show(col, r.before?.[col]), to: show(col, r.after?.[col]) }
      : { label: fieldLabel(col), from: "", to: "changed" };
  });
}

/** The columns that name a row's order, per table, the narrowest first. */
const ORDER_COLS: Record<string, readonly (readonly ["mo" | "bom" | "soi", string])[]> = {
  MasterOrder: [["mo", "mo"]],
  HandoverEntry: [["mo", "mo"], ["bom", "bom"]],
  ReturnEntry: [["mo", "mo"], ["bom", "bom"]],
  // a close-out log row is its closing's order's; an old one names its sales order only
  CloseoutEntry: [["mo", "orderMo"], ["soi", "soi"]],
};
/** The order a row is about, off the row itself (as it is now, else as it was). */
function orderOf(r: AuditRow): AuditLine["order"] {
  if (r.table === "TrackRow") {
    const mo = r.subject?.startsWith("Plan ") ? r.subject.split(" ").at(-1) ?? "" : r.subject ?? ""; // "Plan Dec-2026 PF01/MO/49412"
    return MO_AT_START.test(mo) ? { mo } : null;
  }
  const row = r.after ?? r.before;
  for (const [kind, col] of ORDER_COLS[r.table] ?? []) {
    const v = row?.[col];
    if (typeof v === "string" && v.trim()) return { [kind]: v.trim() };
  }
  return null;
}

/** A row of the log as the history lists it. */
export function auditLine(r: AuditRow): AuditLine {
  return {
    id: r.id,
    atISO: r.atISO,
    who: r.actorName ?? "Not named",
    byAssistant: r.via === "ai" || r.via === "automation",
    what: sentence(r),
    tone: r.action === "insert" ? "add" : r.action === "delete" ? "remove" : "edit",
    changes: changesOf(r),
    kind: AUDIT_TABLE_LABEL[r.table] ?? words(r.table),
    subject: r.subject ?? "",
    // an older recorded row kept its reason inside `after`
    reason: r.reason ?? (r.table === "TrackRow" ? trackRowReason(r.after) : ""),
    line: isProductLine(r.line) ? r.line : null,
    restorable: r.restorable === true,
    order: orderOf(r),
  };
}
