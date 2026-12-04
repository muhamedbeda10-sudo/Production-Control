"use client";

import { Fragment, useMemo, useRef, useState, useTransition, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { BomPrepTag } from "@/components/BomPrepPopup";
import { bomPrepKey, type BomPrepMark } from "@/lib/domain/bomPrep";
import Link from "next/link";
import { CalendarCheck, Check, ChevronDown, ChevronRight, History, Inbox, Pause, Table2, Zap } from "lucide-react";
import { EmptyRow, RowMenuButton, TableEmpty, TableFrame, Th } from "@/components/DataTable";
import { FilterBar, FilterSelect, IconToggle, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { IconTag, IconTagSlot, ProductSwatch } from "@/components/Badge";
import { ItemCard, ItemCards } from "@/components/ItemCards";
import { Meter } from "@/components/Meter";
import { EmptyState, WaitDays, waitShort } from "@/components/primitives";
import { MoCode } from "@/components/ui";
import { useFillOrderGuard } from "@/components/useFillOrderGuard";
import { TONE_TEXT } from "@/components/charts/kit";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { FloorHistoryModal } from "@/components/FloorHistory";
import { recordGroupOutput, recordTrackerTotal } from "@/app/worklist/actions";
import { recordLvTotal } from "@/app/lv/actions";
import { ShiftPicker, withShift } from "@/components/ShiftPicker";
import { SHIFT_REQUIRED } from "@/lib/domain/recordingSlot";
import { isItem } from "@/lib/domain/constants";
import { FAB_SECTIONS, FAB_SECTION_LABEL, FLOOR_WAIT_STEPS, daysWords, floorItemTotals, floorItemsTotal, floorLineMatches, floorRecordedToday, floorSpreadWords, floorTyped, floorWaitStepLabel, floorWaitTone, type FloorItemTotal, type FloorLine, type FloorRow } from "@/lib/domain/floorList";
import { ITEM_PRODUCT } from "@/lib/domain/productColors";
import { formatDayShort } from "@/lib/domain/format";
import { orderHref } from "@/lib/domain/links";
import type { FloorHistoryScope } from "@/lib/domain/floorHistory";
import type { FloorListData } from "@/lib/server/floorList";

// A department's lines on its Floor page: what the department before handed
// over and this one has not done yet. The department records here — the
// pieces done now on a line, typed by hand (a blank box records nothing, so a
// stray click on ✓ never records a whole line; a minus takes back a figure
// recorded by mistake) — and what it finishes goes down to the
// department after it. A transformer line is a BOM's component over its open
// orders: its figure is spread over the MOs as the Plan Tracker's merged row
// spreads it, and it opens into its MOs, each recorded on its own. A panel's
// line is one order, or one part of it. A line recorded on today stays on the
// list, in its place, for the whole day — even once the shift its figure
// counts on has closed; once nothing waits on it, it is ticked Done today and
// takes no more records here (the owner's call: a correction is made on the
// Daily log). A line with nothing waiting and nothing
// recorded today is off the list (the owner's call: no toggle bringing back
// the finished ones — an earlier day's figure is corrected on the Daily log).
// The Plan Trackers show these columns and type none of them: every stage,
// Fabrication and Delivered with the rest, records on its Floor page. On
// Fabrication the lines stand in three tables (`FloorLine.section`): due
// today, the backlog, and the rest of the open orders, cut ahead. On LV
// Punching a pressed part has a second line, its press (`FloorLine.step`). Each line says how long its oldest piece has stood
// here — the longest wait is on top — and the bar narrows the lines by
// rating, wait, urgent, on hold and recorded today. Under the bar stands a
// card per component (a panel's part): what waits on its lines, how many they
// are and the longest wait among them, under the bar's other filters — and a
// card is the component's filter (components/ItemCards).
// What the bar and the cards are set to is kept per department while the
// browser tab is open.
//
// A line's code — and each of its orders — opens the Plan Tracker searched for
// it. A right-click on a line (or its ⋯) opens its menu: History lists every
// record the department made on it — who, when, how many (components/
// FloorHistory) — on the whole line, or on one order of an opened line.

/** The distinct values of a line's field, in order — a filter's choices. */
const choices = (lines: readonly FloorLine[], of: (l: FloorLine) => string) =>
  [...new Set(lines.map(of).filter(Boolean))].sort((a, b) => a.localeCompare(b, "en", { numeric: true })).map((v) => ({ value: v, label: v }));

type Result = { ok: boolean; error?: string };

/** What a row's menu was opened on: a line, or one order of an opened line. */
type MenuTarget = { line: FloorLine; row: FloorRow | null };

/** A line's key as an element id: an MO carries slashes, a BOM may carry a space. */
const domId = (key: string) => `floor-${key.replace(/[^A-Za-z0-9_-]+/g, "-")}`;

/** The record box of a line or of one of its rows: the pieces done now. It
 *  keeps its own draft, so typing in one box draws that box alone. */
function RecordBox({ id, at, label, save, hintOf }: {
  id: string;
  at: { waiting: number; takeBack: number };
  label: string;
  /** Records the figure typed; resolves to why it could not, or null once saved. */
  save: (raw: string) => Promise<string | null>;
  /** Which orders the figure lands on, on a merged line — said before it is saved. */
  hintOf?: (raw: string) => string;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const hint = hintOf && value.trim() !== "" ? hintOf(value) : "";
  const send = () => {
    setError("");
    startTransition(async () => {
      const refused = await save(value);
      if (refused) setError(refused);
      else setValue("");
    });
  };
  const blank = value.trim() === "";
  const title = `${label} — type the pieces done now${at.waiting > 0 ? ` (up to ${at.waiting} waiting)` : ""}; a minus takes back pieces recorded by mistake${at.takeBack > 0 ? ` (up to ${at.takeBack})` : ""}. The difference lands in the Daily log, on the day and shift the bar names.`;
  return (
    <span className="inline-flex flex-col items-center gap-0.5 no-print">
      <span className="inline-flex items-center gap-1">
        <input
          id={id}
          type="number" step={1} min={-at.takeBack} max={at.waiting} inputMode="numeric"
          placeholder="Qty"
          value={value} disabled={pending}
          aria-label={label} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
          title={title}
          onChange={(e) => { setValue(e.target.value); setError(""); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); send(); } }}
          className="w-16 border rounded-md px-1 py-0.5 bg-surface text-sm text-center font-bold tabnum ltr"
        />
        <button
          type="button" className="btn btn-sm btn-primary px-1.5" disabled={pending || blank}
          onClick={send} title={blank ? "Type the pieces done first" : `Record ${value.trim()}`} aria-label={`Record — ${label}`}
        >
          <Check size={14} strokeWidth={3} aria-hidden />
        </button>
      </span>
      {hint && !error && <span id={`${id}-hint`} className="text-xs text-muted tabnum whitespace-nowrap">{hint}</span>}
      {error && <span id={`${id}-err`} role="alert" className="text-xs text-bad-fg whitespace-normal max-w-56 leading-tight">{error}</span>}
    </span>
  );
}

export function FloorList({ data, canEdit, tools, prepMarks }: {
  data: FloorListData;
  canEdit: boolean;
  /** The first stage's page alone: each BOM's drawing & nesting mark, read only (lib/domain/bomPrep.ts). */
  prepMarks?: Record<string, BomPrepMark>;
  /** The page's buttons at the end of the bar — the Floor's reminders (components/FloorReminders.tsx). */
  tools?: React.ReactNode;
}) {
  const [recordInOrder, fillOrderDialog] = useFillOrderGuard();
  // the bar's filters, kept per department (and line) while the tab is open
  const saved = `floor.${data.line}.${data.dept}`;
  const [q, setQ] = useSavedFilter(`${saved}.q`);
  const [partSaved, setPart] = useSavedFilter(`${saved}.part`);
  const [descSaved, setDesc] = useSavedFilter(`${saved}.description`);
  const [waitSaved, setWait] = useSavedFilter(`${saved}.wait`);
  const [urgentSaved, setUrgent] = useSavedFilter(`${saved}.urgent`);
  const [heldSaved, setHeld] = useSavedFilter(`${saved}.held`);
  const [todaySaved, setTodayOnly] = useSavedFilter(`${saved}.today`);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const rowMenu = useContextMenu<MenuTarget>();
  const [historyOf, setHistoryOf] = useState<{ scope: FloorHistoryScope; name: string } | null>(null);
  // the ⋯ a menu was opened from with the keyboard: the focus goes back to it when the history closes
  const opener = useRef<HTMLElement | null>(null);
  // what the last record did, said to a screen reader — the figures change in place
  const [said, setSaid] = useState("");
  // the lines' order when the page opened: a record re-sorts the server's list
  // (a line with nothing waiting goes last), which would move it out of sight
  const [firstOrder] = useState(() => new Map(data.lines.map((l, i) => [l.key, i])));
  const lv = data.line === "LV";
  /** A transformer component's product — the colour its card and its lines wear; a panel's part has none. */
  const productOf = (item: string) => (!lv && isItem(item) ? ITEM_PRODUCT[item] : undefined);
  // Fabrication's page: its lines are what the weekly plans ask of it by today, not what a department handed over
  const plan = data.plan;
  const lead = plan ? daysWords(plan.leadDays) : "";

  // a line finished on an earlier day is off the list: its figures are corrected on the Daily log
  const pool = useMemo(() => data.lines.filter((l) => !l.finished), [data.lines]);
  const descriptions = useMemo(() => choices(pool, (l) => l.description), [pool]);
  const counts = useMemo(() => ({
    urgent: pool.filter((l) => l.urgent).length,
    held: pool.filter((l) => l.held > 0).length,
    today: pool.filter(floorRecordedToday).length,
  }), [pool]);
  // a kept choice the day's lines no longer offer narrows nothing — the bar could not show it
  const description = descriptions.some((o) => o.value === descSaved) ? descSaved : "";
  const minWait = FLOOR_WAIT_STEPS.find((n) => String(n) === waitSaved) ?? 0;
  const urgent = urgentSaved === "1" && counts.urgent > 0;
  const held = heldSaved === "1" && counts.held > 0;
  const todayOnly = todaySaved === "1" && counts.today > 0;
  // what the bar leaves, whatever the component — the cards count these, so every card stays and reads its own
  const barred = useMemo(
    () => pool.filter((l) => floorLineMatches(l, { q, description, minWait, urgent, held, today: todayOnly })),
    [pool, q, description, minWait, urgent, held, todayOnly],
  );
  // on Fabrication the cards count what is due — today's and the backlog — not the rest of the orders, cut ahead
  const cards = useMemo(() => {
    const scheduled = (ls: readonly FloorLine[]) => (plan ? ls.filter((l) => l.section !== "other") : ls);
    return floorItemTotals(scheduled(pool), scheduled(barred));
  }, [pool, barred, plan]);
  // every component of the day's lines has its card: a kept one that has none narrows nothing
  const part = cards.some((t) => t.part === partSaved) ? partSaved : "";
  const all = useMemo(() => floorItemsTotal(cards), [cards]);
  const shown = useMemo(() => {
    const out = part ? barred.filter((l) => floorLineMatches(l, { part })) : barred;
    // the order the page opened with; a line that came later keeps the server's place after them
    const at = (k: string, i: number) => firstOrder.get(k) ?? firstOrder.size + i;
    return out.map((l, i) => ({ l, r: at(l.key, i) })).sort((a, b) => a.r - b.r).map((x) => x.l);
  }, [barred, part, firstOrder]);
  // Fabrication's page reads as three tables — due today, the backlog, and the
  // rest of the open orders no plan asks by today — each under its own head
  // each table folds from its head (›); Not scheduled — every open order's
  // rest, a long list — starts folded, and the choice is kept while the tab is open
  const [foldSaved, setFold] = useSavedFilter(`${saved}.folded`);
  const folded = useMemo(() => new Set((foldSaved || "other").split(",").filter(Boolean)), [foldSaved]);
  const toggleFold = (section: string) => {
    const next = new Set(folded);
    if (next.has(section)) next.delete(section); else next.add(section);
    // "-" keeps "everything open" apart from the default (Not scheduled folded)
    setFold([...next].join(",") || "-");
  };
  const sectioned = useMemo((): { l: FloorLine; head?: { section: (typeof FAB_SECTIONS)[number]; count: number; waiting: number; open: boolean } }[] => {
    if (!plan) return shown.map((l) => ({ l }));
    const out: { l: FloorLine; head?: { section: (typeof FAB_SECTIONS)[number]; count: number; waiting: number; open: boolean } }[] = [];
    for (const section of FAB_SECTIONS) {
      const ls = shown.filter((l) => (l.section ?? "today") === section);
      if (ls.length === 0) continue;
      const open = !folded.has(section);
      out.push({ l: ls[0], head: { section, count: ls.length, waiting: ls.reduce((n, x) => n + x.waiting, 0), open } });
      if (open) for (const l of ls) out.push({ l });
    }
    return out;
  }, [shown, plan, folded]);
  // whether the bar narrows the lines — the cards' figures are then narrowed with them
  const barOn = q.trim() !== "" || description !== "" || minWait > 0 || urgent || held || todayOnly;
  const narrowed = barOn || part !== "";
  const clear = () => { setQ(""); setPart(""); setDesc(""); setWait(""); setUrgent(""); setHeld(""); setTodayOnly(""); };
  const today = data.lines.reduce((s, l) => s + l.today, 0);
  // the day a figure typed now lands on: today (lib/domain/recordingSlot.ts)
  const onToday = data.recording.today;
  const nowWords = onToday ? "today" : `on ${formatDayShort(data.recording.dayISO)}`;
  const nowLabel = onToday ? "Today" : formatDayShort(data.recording.dayISO);

  const toggle = (key: string) => setOpen((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  /** The Plan Tracker searched for a line's code — a panel's line, or one order: for the order. */
  const trackerOf = ({ line, row }: MenuTarget) => orderHref({ ...(lv ? { mo: line.rows[0].mo } : row ? { mo: row.mo } : { bom: line.bom }), line: data.line });
  /** A row's menu: the records the department made on it, and its place on the Plan Tracker. */
  const menuEntries = (t: MenuTarget): MenuEntry[] => {
    const one = t.row ?? (t.line.rows.length === 1 ? t.line.rows[0] : null);
    const name = `${t.line.bom} ${t.line.itemLabel}${one ? ` · ${one.mo}` : ""}`;
    const scope: FloorHistoryScope = { line: data.line, dept: t.line.step ?? data.dept, item: t.line.item, mos: one ? [one.mo] : t.line.rows.map((r) => r.mo) };
    return [
      { heading: name },
      { key: "history", icon: History, label: "History", hint: `Every record ${data.label} made on ${one ? "this order" : "this line"} — who, when and how many`, onSelect: () => setHistoryOf({ scope, name }) },
      { key: "tracker", icon: Table2, label: "Open on the Plan Tracker", hint: "The Plan Tracker, searched for it", href: trackerOf(t) },
    ];
  };
  const closeHistory = () => {
    setHistoryOf(null);
    const from = opener.current;
    // once the popup is gone: the menu entry it remembered is gone with the menu
    requestAnimationFrame(() => { if (from?.isConnected) from.focus(); });
  };
  /** A right-click on a row opens its menu — in a field it stays the browser's (paste, spelling).
   *  On the row's code too, though it is a link: that is where a line is right-clicked, and the
   *  menu opens the same place. */
  const onRowMenu = (e: ReactMouseEvent, t: MenuTarget) => {
    if ((e.target as HTMLElement).closest("input, textarea, select")) return;
    opener.current = null;
    rowMenu.open(e, t);
  };
  /** The same menu from the row's ⋯ — for the keyboard, and a screen with no right-click. */
  const menuButton = (t: MenuTarget, label: string) => (
    <RowMenuButton
      label={`Actions for ${label}`}
      expanded={rowMenu.menu?.payload.line.key === t.line.key && rowMenu.menu.payload.row?.mo === t.row?.mo}
      onOpen={(at) => { opener.current = at.target; rowMenu.open(at, t); }}
    />
  );
  /** A code as its link to the Plan Tracker, searched for it: an order's MO, or a BOM's orders. */
  const toTracker = (to: { mo: string } | { bom: string }, children: ReactNode, cls = "", lead = "") => (
    <Link href={orderHref({ ...to, line: data.line })} className={`hover:underline ${cls}`} title={`${lead}${"mo" in to ? "Open the order" : "Open the code's orders"} on the Plan Tracker`}>{children}</Link>
  );

  /** Record the figure typed on a line — or on one of its orders. Resolves to
   *  why it could not be recorded, or null once it is (the action redraws the page). */
  async function save(line: FloorLine, row: FloorRow | null, raw: string): Promise<string | null> {
    const one = row ?? (line.rows.length === 1 ? line.rows[0] : null);
    const at = one ?? line;
    const typed = floorTyped(raw, at, lv ? "panels" : "pieces", typedMode(line));
    if (!typed.ok) return typed.error;
    const fd = new FormData();
    if (!withShift(fd, lv ? line.step ?? data.dept : data.dept)) return SHIFT_REQUIRED;
    // the same total the Plan Tracker's cell would take, measured from the figure on screen
    fd.set("source", "floor");
    fd.set("total", String(at.done + typed.delta));
    fd.set("base", String(at.done));
    fd.set("item", line.item);
    let send: () => Promise<Result>;
    if (lv) {
      // a pressed part's press line records the press, beside its punch on Punching
      fd.set("stage", line.step ?? data.dept);
      fd.set("mo", line.rows[0].mo);
      send = () => recordLvTotal(fd);
    } else {
      fd.set("dept", data.dept);
      fd.set("bom", line.bom);
      if (one) {
        fd.set("mo", one.mo);
        // more on this MO while one ahead of it in the BOM's fill order still has room is asked about first
        send = () => recordInOrder(recordTrackerTotal, fd);
      } else {
        fd.set("mos", line.rows.map((r) => r.mo).join(","));
        send = () => recordGroupOutput(fd);
      }
    }
    const res = await send();
    if (!res.ok) return res.error ?? "Failed";
    const n = Math.abs(typed.delta);
    setSaid(`${typed.delta > 0 ? `Recorded ${n}` : `Took back ${n}`} on ${line.bom} ${line.itemLabel}${one ? ` (${one.mo})` : ""}.`);
    return null;
  }

  /** How a line's figure is read: against what is due (Fabrication's scheduled
   *  tables), what is left of the order (its Not scheduled table), or what was handed over. */
  function typedMode(line: FloorLine): boolean | "ahead" {
    return line.section === "other" ? "ahead" : !!plan;
  }

  /** Where a merged line's figure lands, said before it is saved. */
  const spreadOf = (line: FloorLine, raw: string): string => {
    const typed = floorTyped(raw, line, "pieces", typedMode(line));
    return typed.ok ? floorSpreadWords(line, typed.delta, data.weekNeeds) : "";
  };

  /** How long the oldest piece waiting has stood here — three days and more is marked, a week and more stands out. */
  const waited = (x: { waiting: number; sinceISO: string | null; ageDays: number | null }) => {
    if (x.waiting <= 0 || x.ageDays === null) return <span className="text-muted">—</span>;
    const days = daysWords(x.ageDays);
    const words = plan
      ? (x.ageDays === 0 ? `Due today — its delivery day is in ${lead}` : `Backlog: ${days} late${x.sinceISO ? ` — it was due at ${data.label} on ${formatDayShort(x.sinceISO)}` : ""}`)
      : x.ageDays === 0 ? `${data.fromLabel} handed it over today` : `The oldest piece has waited ${days}${x.sinceISO ? ` — ${data.fromLabel} handed it over on ${formatDayShort(x.sinceISO)}` : ""}`;
    return <WaitDays days={x.ageDays} words={words} badge />;
  };
  /** A card's line beside its figure: how many lines it counts, and the longest wait among them. */
  const cardLine = (t: Pick<FloorItemTotal, "lines" | "waiting" | "ageDays">) => {
    const tone = floorWaitTone(t.ageDays);
    return (
      <>
        {t.lines} line{t.lines === 1 ? "" : "s"}
        {t.waiting > 0 && t.ageDays !== null && <> · <span className={tone ? `${TONE_TEXT[tone]} font-semibold` : ""}>{waitShort(t.ageDays)}</span></>}
      </>
    );
  };
  /** What a card says on a hover: its figures in words, and what a click does. */
  const cardTitle = (name: string, t: Pick<FloorItemTotal, "lines" | "waiting" | "ageDays">, on: boolean, all = false) => {
    const wait = t.waiting > 0 && t.ageDays !== null
      ? (t.ageDays === 0 ? (plan ? " — all due today" : " — all handed over today") : ` — the ${plan ? "latest is" : "longest has waited"} ${t.ageDays} day${t.ageDays === 1 ? "" : "s"}${plan ? " late" : ""}`)
      : "";
    const click = all ? (on ? "" : " Click to show every one.") : on ? " Click again to show every one." : " Click to show only these lines.";
    return `${name}: ${t.waiting} ${plan ? "to cut" : "waiting"} on ${t.lines} line${t.lines === 1 ? "" : "s"}${wait}${barOn ? ", under the bar's filters" : ""}.${click}`;
  };
  /** A line's figures; `bar` draws how far it is under what is done — on the line, not on its orders. */
  const figures = (x: { received: number; done: number; waiting: number; today: number }, bar = false) => (
    <>
      <td className="p-2 tabnum text-muted">{x.received}</td>
      <td className="p-2 tabnum">
        {x.done}
        {bar && x.received > 0 && <Meter value={x.done / x.received} color={x.done >= x.received ? "var(--ok-fg)" : "var(--info-fg)"} size="sm" className="floor-meter" />}
      </td>
      <td className={`p-2 tabnum font-bold ${x.waiting > 0 ? "text-base text-brand-ink" : "text-muted"}`}>{x.waiting}</td>
      <td className="p-2 tabnum">{x.today !== 0 ? <span className={x.today > 0 ? "text-ok-fg font-semibold" : "text-bad-fg font-semibold"}>{x.today > 0 ? `+${x.today}` : x.today}</span> : <span className="text-muted">·</span>}</td>
    </>
  );
  // the transformers' line carries no rating column — it is the bar's filter, and the BOM's tooltip
  const cols = (lv ? 10 : 9) + (canEdit ? 1 : 0);
  // the panels' punching starts from the plan's quantity: no stage hands it its lines
  const first = lv && data.dept === "Punching";
  const title = plan ? `${data.label} — the weekly plan's lines due by today` : first ? `${data.label} — what the plan asks` : `${data.label} — lines from ${data.fromLabel}`;
  const about = (plan
    ? `Every line the weekly plans ask of ${data.label} by today and it has not cut: a promise is due ${lead} before its delivery day — the ones due today are the day's plan, the ones whose day has passed are backlog — each in its own table; a third table holds what is left of every open order no plan asks by today, where pieces cut ahead of the plan are recorded. ${data.label} records here alone — the pieces cut now on a line, typed by hand (a minus takes back a mistake); the Plan Tracker only reads. What it finishes goes down to Welding.`
    : `${first ? `Every open order's quantity ${data.label} has not punched yet` : `Every line ${data.fromLabel} has finished and ${data.label} has not`}: what was handed over, what is done here and what waits. ${data.label} records here — the pieces done now on a line, typed by hand (a minus takes back a mistake) — and what it finishes goes down to the next department. The Plan Tracker shows this column and does not type it.${first ? " A meter box's Box assy and Bottom cover assy have a second line each, their press: it takes what is punched, and bending takes what is pressed." : ""}`)
    + ` The cards under the bar say what ${plan ? "is to cut" : "waits"} per ${lv ? "part" : "component"} — a click on one narrows the lines to it.`;

  return (
    <section className="mb-6" aria-label={title} data-ai-title={title} data-ai-about={about}>
      {fillOrderDialog}
      {rowMenu.menu && <ContextMenu x={rowMenu.menu.x} y={rowMenu.menu.y} entries={menuEntries(rowMenu.menu.payload)} target={rowMenu.menu.target} onClose={rowMenu.close} />}
      {historyOf && <FloorHistoryModal scope={historyOf.scope} name={historyOf.name} dept={data.label} onClose={closeHistory} />}
      <p className="sr-only" role="status">{said}</p>
      <FilterBar count={shown.length} total={pool.length} onReset={clear} hasActive={narrowed} head={<><SearchBox value={q} onChange={setQ} placeholder={lv ? "Search MO / BOM / part…" : "Search BOM / MO / component…"} share />{canEdit && <ShiftPicker />}</>} actions={tools}>
        {descriptions.length > 1 && <FilterSelect label={lv ? "Product" : "Rating"} value={description} onChange={setDesc} options={descriptions} />}
        <FilterSelect
          label={plan ? "Late" : "Waited"} value={minWait ? String(minWait) : ""} onChange={setWait}
          options={FLOOR_WAIT_STEPS.map((n) => ({ value: String(n), label: floorWaitStepLabel(n) }))}
          title={plan ? `How long ago a line's oldest promise was due at ${data.label} — its delivery day less ${lead}` : `How long the oldest piece of a line has stood here since ${data.fromLabel} handed it over`}
        />
        {counts.urgent > 0 && <IconToggle label="Urgent lines only" icon={Zap} pressed={urgent} onClick={() => setUrgent(urgent ? "" : "1")} count={counts.urgent} />}
        {counts.held > 0 && <IconToggle label="Lines with an order on hold only" icon={Pause} pressed={held} onClick={() => setHeld(held ? "" : "1")} count={counts.held} />}
        {counts.today > 0 && <IconToggle label={`Lines recorded ${nowWords === "today" ? "on today" : nowWords} only`} icon={CalendarCheck} pressed={todayOnly} onClick={() => setTodayOnly(todayOnly ? "" : "1")} count={counts.today} />}
        {today !== 0 && <span className="text-sm text-muted"><b className="text-foreground tabnum">{today}</b> recorded {nowWords}</span>}
      </FilterBar>
      {/* what waits per component — each card is that component's filter */}
      {/* on Fabrication the cards count what is due: none when nothing is scheduled */}
      {pool.length > 0 && cards.length > 0 && (
        <ItemCards label={`${plan ? "To cut" : "Waiting"} per ${lv ? "part" : "component"} — show only`} slide className="mb-3">
          {/* the one over all of them names what every card counts */}
          <ItemCard label={plan ? "All to cut" : "All waiting"} on={part === ""} onClick={() => setPart("")} title={cardTitle(lv ? "All parts" : "All components", all, part === "", true)} value={all.waiting}>{cardLine(all)}</ItemCard>
          {cards.map((t) => {
            const on = part === t.part;
            const product = productOf(t.item);
            // a transformer component reads by its code on the lines: the card says both
            return <ItemCard key={t.part} label={product ? `${t.item} · ${t.part}` : t.part} product={product} on={on} onClick={() => setPart(on ? "" : t.part)} title={cardTitle(t.part, t, on)} value={t.waiting}>{cardLine(t)}</ItemCard>;
          })}
        </ItemCards>
      )}
      {pool.length === 0 ? (
        <EmptyState
          icon={<Inbox size={22} aria-hidden />}
          title={plan ? `Nothing is due at ${data.label}` : `Nothing waits at ${data.label}`}
          hint={plan
            ? `A line lands here ${lead} before its delivery day in the weekly plan and stays, as backlog, until it is cut. Anything cut ahead of the plan is recorded in its Not scheduled table.`
            : `A line lands here as soon as ${data.fromLabel} records pieces on it; what ${data.label} finishes goes down to the next department.`}
        />
      ) : (
        <TableFrame className="bg-surface border rounded-xl">
          {/* on a phone each line is a card, its record box in reach (components/TableCards) */}
          <table className="table-cards w-full text-sm border-collapse" aria-label={plan ? `${data.label}: the lines the weekly plan asks for by today` : `${data.label}: the lines ${data.fromLabel} handed over`}>
            <thead>
              <tr>
                <Th label={lv ? "MO" : "BOM"} />
                <Th label={lv ? "BOM" : "Orders"} hint={lv ? undefined : "The BOM's open orders this line stands for — open the line to record on one of them"} />
                <Th label={lv ? "Part" : "Component"} />
                {lv && <Th label="Product" />}
                {plan
                  ? <Th label="Order" hint="The quantity of the line's orders made in-house — the outsourced share left out" num />
                  : <Th label={`From ${data.fromLabel}`} hint={`What ${data.fromLabel} has handed over, to date`} num />}
                <Th label="Done" hint={`Done at ${data.label}, to date`} num />
                {plan
                  ? <Th label="To cut" hint={`What the weekly plans ask of ${data.label} by today and is not cut yet — a promise is due ${lead} before its delivery day; never more than the order still needs`} num />
                  : <Th label="Waiting" hint={`Handed over and not done at ${data.label} yet`} num />}
                <Th label={nowLabel} hint={`Recorded here ${nowWords} — a wrong figure is taken back with a minus`} num />
                {plan
                  ? <Th label="Late" hint={`Days since its oldest promise was due at ${data.label} (its delivery day less ${lead}): Today is the day's plan, the rest is backlog — the latest comes first`} />
                  : <Th label="Waited" hint={`How long its oldest piece still waiting has stood here since ${data.fromLabel} handed it over — the longest wait comes first`} />}
                {canEdit && <Th label="Record" hint="Type the pieces done now, then ✓ — a minus takes back" className="no-print" />}
                <Th label="" full="Actions" className="no-print" />
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <EmptyRow span={cols}>
                  {narrowed ? (
                    <TableEmpty filtered title="No line matches the filters" action={<button type="button" className="btn btn-sm btn-ghost" onClick={clear}>Clear the filters</button>} />
                  ) : (
                    <TableEmpty title={`Nothing waits at ${data.label}`} />
                  )}
                </EmptyRow>
              )}
              {sectioned.map(({ l, head }) => {
                if (head) return (
                  <tr key={`section|${head.section}`} className="floor-section">
                    {/* a cell across the row — a phone's card list draws it full width too */}
                    <td colSpan={cols} className="!text-start p-0 bg-surface-2">
                      <button
                        type="button"
                        onClick={() => toggleFold(head.section)}
                        aria-expanded={head.open}
                        className="w-full flex items-center gap-1.5 p-2 text-xs font-bold uppercase tracking-wide text-muted hover:text-foreground text-start cursor-pointer"
                        title={head.open ? "Fold this table" : "Open this table"}
                      >
                        <ChevronRight size={14} className={`shrink-0 transition-transform duration-150 ${head.open ? "rotate-90" : ""}`} aria-hidden />
                        {FAB_SECTION_LABEL[head.section]} <span className="tabnum font-semibold normal-case">· {head.count} line{head.count === 1 ? "" : "s"}{head.waiting > 0 ? ` · ${head.waiting} to cut` : ""}</span>
                      </button>
                    </td>
                  </tr>
                );
                const merged = l.rows.length > 1;
                const last = l.rows.length - 1;
                const isOpen = merged && open.has(l.key);
                const first = l.rows[0];
                const name = `${l.bom} ${l.itemLabel}`;
                const product = productOf(l.item);
                // recorded today and nothing left waiting: ticked, kept in its place for the day, and closed to records
                const doneToday = l.waiting <= 0 && l.held < l.rows.length && floorRecordedToday(l);
                return (
                  <Fragment key={l.key}>
                    <tr className={merged ? `casc-head ${isOpen ? "is-open" : ""}` : undefined} onContextMenu={(e) => onRowMenu(e, { line: l, row: null })}>
                      <td className="p-2 font-bold whitespace-nowrap" title={lv ? undefined : l.description || undefined}>
                        <span className="inline-flex items-center gap-1.5">
                          <IconTagSlot>
                            {doneToday && <IconTag kind="applied" label="Done today" title="Nothing waits on it — recorded today. It stays on the list for the day; a wrong figure is corrected on the Daily log." />}
                            {!doneToday && l.urgent && <IconTag kind="urgent" />}
                            {!doneToday && !l.urgent && l.held > 0 && <IconTag kind="hold" title={l.held === l.rows.length ? "On hold — nothing is recorded on it until it is released" : `${l.held} of its ${l.rows.length} orders on hold take no part`} />}
                          </IconTagSlot>
                          {lv
                            ? toTracker({ mo: first.mo }, <MoCode mo={first.mo} />, "text-brand-ink")
                            : toTracker({ bom: l.bom }, l.bom, "text-brand-ink", l.description ? `${l.description} — ` : "")}
                          {!lv && prepMarks && <BomPrepTag line="TR" bom={l.bom} mark={prepMarks[bomPrepKey(l.bom)]} readOnly />}
                          {!lv && l.description && <span className="sr-only">, {l.description}</span>}
                        </span>
                      </td>
                      <td className="p-2 whitespace-nowrap">
                        {lv ? <span className="inline-flex items-center gap-1.5">{toTracker({ bom: l.bom }, l.bom)}{prepMarks && <BomPrepTag line="LV" bom={l.bom} mark={prepMarks[bomPrepKey(l.bom)]} readOnly />}</span> : merged ? (
                          <button type="button" className="pill pill-muted cursor-pointer tabnum" aria-expanded={isOpen} aria-label={`${l.rows.length} MOs of ${name}`} onClick={() => toggle(l.key)}>
                            {isOpen ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}{l.rows.length} MOs
                          </button>
                        ) : toTracker({ mo: first.mo }, <MoCode mo={first.mo} className="text-xs text-muted" />)}
                      </td>
                      <td className="p-2 font-semibold whitespace-nowrap" title={lv ? undefined : l.itemLabel}>
                        {lv ? l.itemLabel : <span className="inline-flex items-center gap-1.5">{product && <ProductSwatch product={product} />}{l.item}</span>}
                      </td>
                      {lv && <td className="p-2 text-xs text-muted">{l.description || "—"}</td>}
                      {figures(l, true)}
                      <td className="p-2">{waited(l)}</td>
                      {canEdit && (
                        <td className="p-2 no-print">
                          {doneToday ? <span className="text-xs text-muted">Done</span> : <RecordBox
                            id={domId(l.key)} at={merged ? l : first} label={`${name}${merged ? ` over its ${l.rows.length} orders` : ` on ${first.mo}`}`}
                            save={(raw) => save(l, null, raw)} hintOf={merged ? (raw) => spreadOf(l, raw) : undefined}
                          />}
                        </td>
                      )}
                      <td className="p-2 no-print">{menuButton({ line: l, row: null }, name)}</td>
                    </tr>
                    {/* the opened line's orders stand in a frame with it (the Cascade in globals.css) */}
                    {isOpen && l.rows.map((r, i) => {
                      const key = `${l.key}|${r.mo}`;
                      return (
                        <tr key={key} className={`casc-row ${i === last ? "casc-end" : ""}`} onContextMenu={(e) => onRowMenu(e, { line: l, row: r })}>
                          <td className="p-2" />
                          <td className="p-2 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <IconTagSlot>{r.onHold ? <IconTag kind="hold" title="On hold — nothing is recorded on it until it is released" /> : r.urgent ? <IconTag kind="urgent" /> : null}</IconTagSlot>
                              {toTracker({ mo: r.mo }, <MoCode mo={r.mo} className="text-xs font-semibold" />)}
                            </span>
                          </td>
                          <td className="p-2" />
                          {lv && <td className="p-2" />}
                          {figures(r)}
                          <td className="p-2">{waited(r)}</td>
                          {canEdit && (
                            <td className="p-2 no-print">
                              {/* an order with nothing left waiting takes no more records here — the Daily log corrects it */}
                              {!r.onHold && r.waiting > 0 && (
                                <RecordBox
                                  id={domId(key)} at={r} label={`${name} on ${r.mo}`}
                                  save={(raw) => save(l, r, raw)}
                                />
                              )}
                            </td>
                          )}
                          <td className="p-2 no-print">{menuButton({ line: l, row: r }, `${name} on ${r.mo}`)}</td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </TableFrame>
      )}
    </section>
  );
}
