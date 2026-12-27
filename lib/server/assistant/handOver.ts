import "server-only";
import type { Given } from "@/lib/domain/assistant/answer";
import { Refused } from "@/lib/domain/assistant/ask";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { formatDayShort } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { dayHref } from "@/lib/domain/pageDay";
import { prisma } from "@/lib/db";
import { userCan } from "@/lib/server/access";
import { pageDay } from "@/lib/server/pageDay";
import { mayOpenPapers } from "@/lib/server/paperRights";
import { listReports } from "@/lib/server/reports/store";
import { dayPapers, recordedDays } from "@/lib/server/tracking";
import type { Desk } from "./tools";

// What the assistant hands over in the chat (#1376, Beda 27-12): the kept photo of a paper, the picture of an order, a
// report's Excel file. The answer holds its address alone and the browser fetches it from the app, so nothing that is on
// it goes to the model or its provider.

/** More photos than this are not looked at in a chat: the rest is asked for by shift or machine. */
export const PAPERS_MOST = 8;
/** An order is looked for on its last days with papers. */
const ORDER_DAYS = 3;

interface HandIn { what: "papers" | "order_picture" | "report" | "kept"; day?: string; shift?: "full" | "day" | "night"; line?: ProductLine; machine?: string; stage?: string; order?: string; report?: string; from?: string; to?: string }

export async function handOver(d: Desk, i: HandIn): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: d.userId } });
  if (!user || !userCan(user, "assistant.use")) throw new Refused("This account may not see it.");
  if (i.what === "kept") { give(d, { kind: "kept", href: "kept" }); return "The list of what you keep stands under your answer. The person reads, changes and removes there: say so in one sentence, and do not repeat what is on it."; }
  if (i.what === "papers") { if (!mayOpenPapers(user)) throw new Refused("This account may not open the papers. Say so."); return papers(d, i); }
  if (i.what === "order_picture") { if (!userCan(user, "trace.read")) throw new Refused("This account may not open orders. Say so."); return orderPicture(d, i); }
  if (!userCan(user, "report.read")) throw new Refused("This account may not open the reports. Say so.");
  return report(d, i);
}

/** A day as the model wrote it: a real one, or the symbol of one. */
function dayOf(d: Desk, said: string | undefined, of: string): string | undefined {
  if (!said) return undefined;
  const f = d.ledger.figureOf(said), day = f?.f === "day" ? String(f.v) : said;
  const serial = /^\d{4}-\d{2}-\d{2}$/.test(day) ? serialOf(day) : null;
  if (serial === null) throw new Refused(`"${of}" is a day: write it as year-month-day, or give the symbol of a day.`);
  return day;
}

type HasHref = Extract<Given, { href: string }>;
/** The same thing asked for twice in one answer stands under it once. */
function give(d: Desk, g: HasHref): void { if (!d.given.some((x) => x.kind === g.kind && "href" in x && x.href === g.href)) d.given.push(g); }

const even = (s: string) => s.toLowerCase().replace(/[\s-]+/g, "");
const uniq = (xs: readonly string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

async function papers(d: Desk, i: HandIn): Promise<string> {
  const { ledger } = d, name = i.order ? ledger.nameOf(i.order) : null;
  if (i.order && name?.k !== "O" && name?.k !== "B") throw new Refused(`"${i.order}" is no symbol of an order or a model. Look it up with find.`);
  const asked = dayOf(d, i.day, "day"), newest = (await recordedDays())?.[0];
  if (newest === undefined) return "No production is recorded in the app yet.";
  const days = asked ? [asked] : name
    ? (await prisma.factPaper.findMany({ where: name.k === "O" ? { mo: name.label } : { bom: name.label }, distinct: ["day"], orderBy: { day: "desc" }, take: ORDER_DAYS, select: { day: true } })).map((r) => r.day.toISOString().slice(0, 10))
    : [isoOf(newest)];
  if (!days.length) return "No recorded paper names it.";
  const has = (cell: string, want?: string) => !want || even(cell).includes(even(want));
  const found: { given: HasHref; said: string }[] = [], seen = new Set<string>(), machines = new Set<string>(), bare: string[] = [];
  let more = 0;
  for (const day of days) for (const p of (await dayPapers(day)) ?? []) {
    const rows = [...p.log, ...p.extra];
    for (const r of rows) if (r.machine) machines.add(r.machine);
    const fits = rows.filter((r) => has(r.machine, i.machine) && has(r.stage, i.stage) && (!i.line || r.line === i.line) && (!i.shift || i.shift === "full" || r.shift.toLowerCase() === i.shift)
      && (!name || (name.k === "B" ? r.bom === name.label : r.mo === name.label || r.placedMo === name.label || !!r.placedOn?.some((x) => x.mo === name.label))));
    // a paper of attendance alone has no machine, stage, line or order to be asked for by
    const people = !rows.length && !i.machine && !i.stage && !i.line && !name ? p.att.filter((a) => !i.shift || i.shift === "full" || a.shift.toLowerCase() === i.shift) : [];
    if (!fits.length && !people.length) continue;
    const shifts = uniq([...fits, ...people].map((r) => r.shift)), stages = people.length ? ["Attendance"] : uniq(fits.map((r) => r.stage)), on = uniq(fits.map((r) => r.machine));
    const title = [stages.slice(0, 2).join(" and "), on.slice(0, 2).join(" and ")].filter(Boolean).join(", "), note = [formatDayShort(day), shifts.join(" and ")].filter(Boolean).join(", ");
    const words = `${ledger.text(title || "a paper", "a paper")}, ${ledger.figure(day, "day", "the paper's day")}, ${shifts.join(" and ") || "no shift written"}`;
    const kept = p.files.filter((f) => f.url);
    if (!kept.length) { bare.push(`${words} (${p.recording === null ? "typed, with no paper" : "its photo was not kept"})`); continue; }
    for (const f of kept) {
      if (seen.has(f.url!)) continue;
      seen.add(f.url!);
      if (found.length >= PAPERS_MOST) { more++; continue; }
      found.push({ given: { kind: "paper", href: f.url!, name: f.name, title: title || "Paper", note, turn: f.turn ?? 0 }, said: words });
    }
  }
  for (const f of found) give(d, f.given);
  if (!found.length && !bare.length) return `No recorded paper fits that${asked || !name ? ` on ${ledger.figure(days[0], "day", "the day looked at")}` : ""}.${i.machine && machines.size ? ` The machines on the papers of then: ${[...machines].map((m) => ledger.text(m, "machine")).join("; ")}.` : ""}`;
  return [
    found.length ? `${ledger.figure(found.length, "int", "photos handed over")} now under your answer: ${found.map((f) => f.said).join("; ")}.` : "No photo is kept of what was asked for, so none stands under your answer.",
    more ? `${ledger.figure(more, "int", "photos left out")} more fit and are left out: say so, and that a shift, a machine or a stage narrows them.` : "",
    bare.length ? `Recorded, and with no photo: ${bare.slice(0, PAPERS_MOST).join("; ")}.` : "",
  ].filter(Boolean).join("\n");
}

async function orderPicture(d: Desk, i: HandIn): Promise<string> {
  const name = i.order ? d.ledger.nameOf(i.order) : null;
  if (name?.k !== "O" && name?.k !== "B") throw new Refused("Say which order or model by its symbol. Look it up with find.");
  const one = await prisma.factStage.findFirst({ where: name.k === "O" ? { mo: name.label } : { bom: name.label }, orderBy: { day: "desc" }, select: { line: true } });
  if (!one) throw new Refused("The app has no order by that name.");
  const day = dayOf(d, i.day, "day"), link = traceHref({ ...(name.k === "O" ? { mo: name.label } : { bom: name.label }), line: one.line as ProductLine });
  const at = day ? await pageDay({ day }) : null;
  give(d, { kind: "order", href: at ? dayHref(link, at) : link, title: name.label });
  return `The picture of ${d.ledger.name(name.k, name.label)} stands under your answer, with a button to send it.`;
}

async function report(d: Desk, i: HandIn): Promise<string> {
  const all = (await listReports()).filter((r) => r.spec), names = () => `The reports are: ${all.map((r) => d.ledger.text(r.title, "report")).join("; ")}.`;
  if (!i.report) throw new Refused(names());
  const want = even(d.ledger.meant(i.report)), exact = all.filter((x) => even(x.title) === want || even(x.slug) === want), near = exact.length ? exact : all.filter((x) => even(x.title).includes(want));
  const r = near.length === 1 ? near[0] : null;
  if (!r) throw new Refused(`No one report has that name. ${names()}`);
  const kinds = new Set(r.spec!.filters.map((f) => f.kind as string)), q = new URLSearchParams(), days = ((await recordedDays()) ?? []).map(isoOf);
  if (!days.length) return "No production is recorded in the app yet.";
  const day = dayOf(d, i.day, "day"), to = dayOf(d, i.to, "to"), from = dayOf(d, i.from, "from");
  let note = "";
  if (kinds.has("period")) {
    const a = from ?? day, b = to ?? (from ? days[0] : day);
    if (a && b) {
      if (a > b) throw new Refused("The period ends before it begins.");
      q.set("from", a); q.set("to", b);
      note = a === b ? formatDayShort(a) : `${formatDayShort(a)} to ${formatDayShort(b)}`;
    }
  } else if (kinds.has("day")) {
    if (from && to && from !== to) throw new Refused("This report is made for one day, not for a period.");
    const on = day ?? to ?? from ?? days[0];
    if (!days.includes(on)) return `No papers are recorded for ${d.ledger.figure(on, "day", "the day asked")}, so there is no file. The last recorded day is ${d.ledger.figure(days[0], "day", "the last recorded day")}.`;
    q.set("day", on);
    note = formatDayShort(on);
  }
  if (i.shift && i.shift !== "full" && kinds.has("shift")) { q.set("shift", i.shift); note = [note, i.shift === "day" ? "Day" : "Night"].filter(Boolean).join(", "); }
  if (i.line && kinds.has("line")) { q.set("line", i.line); note = [note, i.line].filter(Boolean).join(", "); }
  give(d, { kind: "report", href: `/api/reports/run/${r.slug}${q.size ? `?${q}` : ""}`, title: r.title, note });
  return `The Excel file of "${d.ledger.text(r.title, "report")}" stands under your answer${note ? `, for ${d.ledger.text(note, "what it covers")}` : ", for its usual period"}, with a button that downloads it.`;
}
