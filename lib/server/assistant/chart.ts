import "server-only";
import { Refused, type AskIn } from "@/lib/domain/assistant/ask";
import { CHARTS_MOST, chartOf, type ChartIn } from "@/lib/domain/assistant/chart";
import { SHEET_ROWS } from "@/lib/domain/assistant/lookUp";
import { Spoken } from "@/lib/domain/assistant/spoken";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { LINE_NAME, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import type { MapLine } from "@/lib/tracking/factoryMap";
import { prisma } from "@/lib/db";
import { userCan } from "@/lib/server/access";
import { mapOfDay } from "@/lib/server/factoryMap";
import { recordedDays } from "@/lib/server/tracking";
import { readRows } from "./makeExcel";
import type { Desk } from "./tools";

// Charts and the map of the stations in the chat (#1419): drawn by the app's own parts, off rows the app reads.

const room = (d: Desk): void => { if (d.given.filter((g) => g.kind === "chart" || g.kind === "map").length >= CHARTS_MOST) throw new Refused("No more charts fit under one answer."); };

export async function chart(d: Desk, i: ChartIn): Promise<string> {
  room(d);
  if (!i.sql === !i.ask) throw new Refused("Give the rows once: sql, or ask.");
  const said = new Spoken(d.spoken), title = said.text(i.title, d.ledger), names = (i.names ?? []).map((n) => said.text(n, d.ledger)), unit = i.unit ? said.text(i.unit, d.ledger) : "";
  const rows = await readRows(d, { sql: i.sql, ask: i.ask as AskIn | undefined, name: i.title }, SHEET_ROWS);
  d.given.push({ kind: "chart", title, input: chartOf(i, rows, title, names, unit) });
  const from = d.ledger.read({ title: "The chart under this answer", said: title, href: null }), format = new Map(rows.columns.map((c) => [c.id, c.format]));
  const name = (r: Record<string, unknown>, id: string) => (format.get(id) === "day" ? d.ledger.figure(String(r[id]), "day", id, from) : d.ledger.text(d.names.hidden(String(r[id] ?? "none"), d.ledger, true), id, undefined, String(r[id] ?? "none")));
  const top = i.y.flatMap((id) => {
    const f = format.get(id) ?? "num", of = rows.rows.filter((r): r is Record<string, number> => typeof r[id] === "number");
    if (!of.length) return [];
    const by = [...of].sort((a, b) => b[id] - a[id]), one = (r: Record<string, unknown>) => `${name(r, i.x)}${i.series ? ` ${name(r, i.series)}` : ""} ${d.ledger.figure(r[id] as number, f, id, from)}`;
    return [`${id}: highest ${one(by[0])}, lowest ${one(by[by.length - 1])}`];
  });
  return `Drawn: the chart stands under your answer (${d.ledger.figure(rows.rows.length, "int", "its rows", from)} rows). ${top.join("; ")}. Say in one or two sentences what it shows, with no table of the same figures.`;
}

/** The map of the stations the pages draw (R023), of the lines this person sees. */
export async function mapShown(userId: number, day: string, line: ProductLine | null): Promise<MapLine[] | null> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return null;
  const lines = PRODUCT_LINES.filter((l) => (!line || l === line) && userCan(user, "tracker.read", l)), map = lines.length ? await mapOfDay(day, lines) : null;
  return map?.are === "read" ? map.lines : null;
}

export async function stationMap(d: Desk, i: { day?: string; line?: ProductLine }): Promise<string> {
  room(d);
  const f = i.day ? d.ledger.figureOf(i.day) : null, newest = (await recordedDays())?.[0], day = i.day ? (f?.f === "day" ? String(f.v) : i.day) : newest === undefined ? "" : isoOf(newest);
  if (!day) return "No production is recorded in the app yet.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || serialOf(day) === null) throw new Refused("day is written year-month-day, or as the symbol of a day.");
  const lines = await mapShown(d.userId, day, i.line ?? null);
  if (!lines) return "The map of that day could not be read just now. Say so.";
  d.given.push({ kind: "map", day, line: i.line ?? null });
  const from = d.ledger.read({ title: "The map of the stations", said: day, href: null });
  return [
    `Drawn under your answer: where work waits, station by station, ${d.ledger.figure(day, "day", "the day of the map", from)}.`,
    ...lines.map((l) => `${LINE_NAME[l.line]}: ${l.stops.filter((s) => s.state === "days" && s.days !== null).map((s) => `${s.name} ${d.ledger.figure(s.days!, "num", `days of work waiting at ${s.name}`, from)} days`).join("; ") || "no days known"}.`),
    "Say in one or two sentences where work piles up.",
  ].join("\n");
}
