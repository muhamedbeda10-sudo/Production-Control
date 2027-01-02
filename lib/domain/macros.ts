import { addDaysISO, daysBetweenISO } from "./dateSlicer";
import { parseISODate } from "./dates";
import { LINE_WORD, isProductLine } from "./lines";

// Macros (#1367): a name and its steps in order, kept on a person's account and shared with the assistant. A step opens a
// page as it was set up, its address, and may take the Excel file of that report. It saves and deletes nothing: what a
// page saves still needs the page's own press. This file is the one shape and the one check of them; the writes are
// lib/server/macros.ts. Pure.

/** The day of a step moves with the days: so many recorded days before the newest, a period so many days before it, or
 *  the month up to it. Without one the page opens on the newest day, or on the day its address names. */
export type StepWhen = { back: number } | { from: number; to: number } | { month: true };
export interface PageStep { do: "open"; /** What the step is called. */ label: string; /** The page's address. */ to: string; when?: StepWhen; /** Takes the report's Excel file. */ file?: true }
/** A step of a kind this version does not carry out: kept as it is and passed over with a word. */
export interface OtherStep { do: string; label: string; [more: string]: unknown }
export type MacroStep = PageStep | OtherStep;
export interface Macro { id: string; name: string; steps: MacroStep[] }
/** The recorded days, newest first, and the day a page opens on by itself. */
export interface MacroDays { newest: string; days: readonly string[] }

export const MACRO_LIMITS = { macros: 12, steps: 8, /** Hadi's maker gives a name so long. */ name: 20, label: 80, to: 600, other: 1500 } as const;
/** A day or period further back than this is that very day, not "so many days ago". */
const MOVES = { days: 6, span: 92, /** Lengths picked as "the last so many days", on whatever day of the month they begin. */ last: [7, 14, 30] as readonly number[] } as const;

export const isPageStep = (s: MacroStep): s is PageStep => s.do === "open";

/** The pages a step may open, each with the views its address may name. */
export const MACRO_PAGES: readonly { path: string; label: string; views?: Readonly<Record<string, string>> }[] = [
  { path: "/today", label: "The factory today", views: { machines: "Machines", outside: "Work on no order" } },
  { path: "/orders", label: "Late orders", views: { order: "All orders", station: "By station", now: "Worked on", finished: "Finished", asked: "Asked for", handover: "To hand over", delays: "Delay record" } },
  { path: "/plans", label: "The month plan", views: { month: "Will it finish", months: "Month against month", all: "Every plan", week: "The week's plan", compare: "Compare with a list" } },
  { path: "/records", label: "Records", views: { look: "To look at", rows: "All rows", papers: "Papers", attendance: "Attendance", stops: "Machine stops" } },
  { path: "/trace", label: "Order" },
  { path: "/reports/checks", label: "Checks" },
  { path: "/reports", label: "Report" },
  { path: "/admin/library", label: "Setup" },
  { path: "/admin/users", label: "Users" },
  { path: "/admin/history", label: "Change history" },
];
const REPORT = /^\/reports\/(?!(?:checks|catalog)$)([a-z0-9-]{1,60})$/;
const DAY_WORDS = ["day", "from", "to"], /** Of one day's rows: they mean nothing on another day. */ OF_A_DAY = ["paper", "row", "cell"];

/** An address of the app as its path and words; null for anything that is no page a step may open. */
function partsOf(to: string): { path: string; q: URLSearchParams } | null {
  if (!/^\/(?![/\\])[^\\#\s]*$/.test(to) || to.length > MACRO_LIMITS.to) return null;
  const [path, query = ""] = to.split("?");
  return REPORT.test(path) || MACRO_PAGES.some((p) => p.path === path) ? { path, q: new URLSearchParams(query) } : null;
}
const joined = (path: string, q: URLSearchParams) => `${path}${q.size ? `?${q}` : ""}`;
const isISO = (s: string | null): s is string => !!s && !!parseISODate(s);

/** The address the Excel file of a report's page is made at; null where the page has no file of its own. */
export function fileOf(address: string): string | null {
  const at = partsOf(address), slug = at && REPORT.exec(at.path)?.[1];
  return at && slug ? `/api/reports/run/${slug}${at.q.size ? `?${at.q}` : ""}` : null;
}

/** What a page is called by its address: its view, its line and what it shows only. */
export function pageSays(address: string): string {
  const at = partsOf(address);
  if (!at) return "A page";
  const report = REPORT.exec(at.path)?.[1], page = MACRO_PAGES.find((p) => p.path === at.path), said = (k: string) => at.q.get(k)?.trim() ?? "";
  const name = report ? `${report.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())} report` : at.path === "/trace" ? said("mo") || said("bom") || "Order" : page!.views?.[said("view")] ?? page!.label;
  const line = said("line"), only = { late: "late", soon: "will be late", unsaid: "no reason yet", week: "on the week plan", nomap: "no parts map" }[said("only")];
  const shift = said("shift").toLowerCase();
  const month = said("month"), week = at.path === "/plans" ? said("plan") : "";
  return [name, week && `week ${week}`, isProductLine(line) && LINE_WORD[line], month && month !== "all" && month, only, said("find") || said("q"), shift === "day" || shift === "night" ? `${shift} shift` : ""].filter(Boolean).join(", ").slice(0, MACRO_LIMITS.label);
}

/** The page on screen as a step: a day of the last few moves with the days, an older one stays that day. */
export function stepOf(address: string, d: MacroDays, file = false): PageStep | null {
  const at = partsOf(address);
  if (!at) return null;
  const { path, q } = at, day = q.get("day"), from = q.get("from"), to = q.get("to");
  let when: StepWhen | undefined, moves = !day && !from && !to;
  const one = isISO(from) && from === to ? from : !from && isISO(day) ? day : null;
  if (one) {
    const back = d.days.indexOf(one);
    if (one === d.newest || back === 0) moves = true;
    else if (back > 0 && back <= MOVES.days) { when = { back }; moves = true; }
  } else if (isISO(from) && isISO(to) && from < to) {
    // only a period that runs up to the newest day moves with it: a finished month or week is that one
    const long = daysBetweenISO(from, to) + 1;
    if (to >= d.newest && long <= MOVES.span) when = from === `${to.slice(0, 7)}-01` && !MOVES.last.includes(long) ? { month: true } : { from: long - 1, to: 0 };
    moves = !!when;
  }
  if (moves) for (const k of [...DAY_WORDS, ...OF_A_DAY]) q.delete(k);
  return { do: "open", label: pageSays(address), to: joined(path, q), ...(when && { when }), ...(file && fileOf(address) && { file: true as const }) };
}

/** Where a step leads now. */
export function addressOf(s: PageStep, d: MacroDays): string {
  const at = partsOf(s.to);
  if (!at) return "/";
  if (s.when) {
    for (const k of DAY_WORDS) at.q.delete(k);
    if ("back" in s.when) { const day = d.days[Math.min(s.when.back, d.days.length - 1)]; if (day) at.q.set("day", day); }
    else {
      at.q.set("from", "month" in s.when ? `${d.newest.slice(0, 7)}-01` : addDaysISO(d.newest, -s.when.from));
      at.q.set("to", "month" in s.when ? d.newest : addDaysISO(d.newest, -s.when.to));
    }
  }
  return joined(at.path, at.q);
}

/** What a step does, in words: its page, its day and its file. */
export function stepSays(s: MacroStep): string {
  if (!isPageStep(s)) return s.label;
  const w = s.when, q = partsOf(s.to)?.q, day = q?.get("day"), from = q?.get("from"), to = q?.get("to");
  const days = !w ? (from && to ? `${from} to ${to}` : day ?? "") : "back" in w ? (w.back === 1 ? "the recorded day before the newest" : `${w.back} recorded days before the newest`)
    : "month" in w ? "the month so far" : `${w.from - w.to + 1} days${w.to ? `, up to ${w.to} before the newest` : ""}`;
  return [s.label, days, s.file && "with its Excel file"].filter(Boolean).join(", ");
}

const whole = (v: unknown, most: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= most;
const textOf = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };
const no = (error: string): { ok: false; error: string } => ({ ok: false, error });

function whenOf(raw: unknown): StepWhen | null {
  const w = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (w.month === true) return { month: true };
  if (whole(w.back, 60)) return { back: w.back };
  return whole(w.from, 400) && whole(w.to, 400) && w.from >= w.to ? { from: w.from, to: w.to } : null;
}

function checkStep(raw: unknown, n: number): Checked<MacroStep> {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, label = textOf(s.label);
  if (typeof s.do !== "string" || !/^[a-z]{1,20}$/.test(s.do)) return no(`Step ${n} does not say what it does.`);
  if (s.do !== "open") return label && JSON.stringify(s).length <= MACRO_LIMITS.other ? { ok: true, value: s as OtherStep } : no(`Step ${n} has no name, or is too long.`);
  const at = typeof s.to === "string" ? partsOf(s.to) : null;
  if (!at) return no(`Step ${n} opens no page of the app.`);
  const to = joined(at.path, at.q), when = s.when === undefined ? undefined : whenOf(s.when);
  if (when === null) return no(`Step ${n} does not say its days.`);
  if (label.length > MACRO_LIMITS.label) return no(`The name of step ${n} is longer than ${MACRO_LIMITS.label} letters.`);
  if (s.file !== undefined && s.file !== true && s.file !== false) return no(`Step ${n} does not say whether it takes the file.`);
  if (s.file && !fileOf(to)) return no(`Step ${n} asks for an Excel file, and only a report has one.`);
  return { ok: true, value: { do: "open", label: label || pageSays(to), to, ...(when && { when }), ...(s.file === true && { file: true as const }) } };
}

/** The one check of a macro, whoever made it: the person, the assistant or a program. */
export function checkMacro(raw: unknown): Checked<Macro> {
  const m = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, name = textOf(m.name);
  if (typeof m.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(m.id)) return no("The macro has no mark of its own.");
  if (!name) return no("Give the macro a name.");
  if (name.length > MACRO_LIMITS.name) return no(`A macro's name is up to ${MACRO_LIMITS.name} letters.`);
  if (!Array.isArray(m.steps) || !m.steps.length) return no("A macro has one step or more.");
  if (m.steps.length > MACRO_LIMITS.steps) return no(`A macro has up to ${MACRO_LIMITS.steps} steps.`);
  const steps: MacroStep[] = [];
  for (const [i, s] of m.steps.entries()) { const c = checkStep(s, i + 1); if (!c.ok) return c; steps.push(c.value); }
  return { ok: true, value: { id: m.id, name, steps } };
}

/** The kept text as a list: an entry this version cannot read stays in it, whole. */
export function listOf(text: string): unknown[] {
  try { const l: unknown = JSON.parse(text || "[]"); return Array.isArray(l) ? l : []; } catch { return []; }
}
export const macrosIn = (list: readonly unknown[]): Macro[] => list.flatMap((raw) => { const c = checkMacro(raw); return c.ok ? [c.value] : []; });
const idOf = (raw: unknown) => (raw && typeof raw === "object" ? (raw as { id?: unknown }).id : undefined);

/** The list with one macro kept in it: in its place when it is there, else at the end. */
export function withMacro(list: readonly unknown[], m: Macro): Checked<unknown[]> {
  const at = list.findIndex((x) => idOf(x) === m.id), same = macrosIn(list).find((x) => x.id !== m.id && x.name.toLowerCase() === m.name.toLowerCase());
  if (same) return no(`There is a macro named ${same.name} already: give this one another name.`);
  if (at < 0 && list.length >= MACRO_LIMITS.macros) return no(`${MACRO_LIMITS.macros} macros are kept at most: remove one first.`);
  return { ok: true, value: at < 0 ? [...list, m] : list.map((x, i) => (i === at ? m : x)) };
}
export const withoutMacro = (list: readonly unknown[], id: string): unknown[] => list.filter((x) => idOf(x) !== id);

// ---- the ready ones ----
const open = (to: string, more: Pick<PageStep, "when" | "file"> = {}): PageStep => ({ do: "open", label: pageSays(to), to, ...more });
const lines = (to: string): PageStep[] => (["TR", "LV", "MB"] as const).map((l) => open(`${to}&line=${l}`));
const ready = (id: string, name: string, steps: PageStep[]): Macro => ({ id: `ready-${id}`, name, steps });

const MORNING = ready("morning", "Morning round", [open("/today"), open("/records?view=look"), open("/orders"), open("/plans?view=month")]);
const CLOSE = ready("close", "Close the day", [open("/records?view=look"), open("/records?view=attendance"), open("/records?view=stops"), open("/reports/checks")]);
const EXCEL = ready("excel", "Day's Excel", [open("/reports/production", { file: true })]);
const LATE = ready("late", "Late, each line", lines("/orders?view=order&only=late"));
const UNSAID = ready("unsaid", "No reason yet", lines("/orders?view=order&only=unsaid"));
const NEAR = ready("near", "Nearly finished", lines("/orders?view=order&by=near"));

const READY: Readonly<Record<string, readonly Macro[]>> = {
  "/today": [MORNING, CLOSE, EXCEL],
  "/orders": [LATE, UNSAID, NEAR],
  "/plans": [ready("plans", "Month and week", [open("/plans"), open("/plans?view=month"), open("/plans?view=week")]), ready("week", "Week's orders", [open("/plans?view=week"), open("/orders?view=order&line=TR&only=week")]), LATE],
  "/records": [CLOSE, ready("before", "The day before", [open("/records?view=rows", { when: { back: 1 } }), open("/records?view=attendance", { when: { back: 1 } }), open("/records?view=stops", { when: { back: 1 } })]), ready("stops", "Week's stops", [open("/records?view=stops&span=7")])],
  "/reports": [EXCEL, ready("excel-lines", "Excel, each line", (["TR", "LV", "MB"] as const).map((l) => open(`/reports/production?line=${l}`, { file: true }))), ready("excel-before", "Excel, day before", [open("/reports/production", { when: { back: 1 }, file: true })])],
};
/** The ready macros that fit a page. */
export const readyMacros = (path: string): readonly Macro[] => READY[path === "/trace" ? "/orders" : Object.keys(READY).find((p) => path === p || path.startsWith(`${p}/`)) ?? "/today"]!;
/** Every ready one, once. */
export const allReady = (): Macro[] => [...new Map(Object.values(READY).flat().map((m) => [m.id, m])).values()];
