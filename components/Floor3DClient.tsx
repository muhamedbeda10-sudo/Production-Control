"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { startPoll } from "@/lib/poll";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Boxes, Cog, Focus, Forklift, Hourglass, MonitorPlay, PackageOpen, Palette, SearchX, X } from "lucide-react";
import { FilterSelect, IconToggle, SearchBox } from "@/components/FilterControls";
import { TableExport } from "@/components/TableExport";
import { EmptyState, Kpi, KpiStrip, WaitDays } from "@/components/primitives";
import { TableFrame, Th } from "@/components/DataTable";
import { IconTag, IconTagSlot, ProductSwatch } from "@/components/Badge";
import { LINE_ICON } from "@/components/icons";
import { MoCode } from "@/components/ui";
import { PrintScope } from "@/components/PrintHeader";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { FloorMachinesList } from "@/components/FloorMachinesList";
import { useLessMotion, useWebgl } from "@/components/webgl";
import { stopDurationLabel } from "@/lib/domain/downtime";
import { MACHINE_STATE_LABEL, machineStates, type FloorMachine } from "@/lib/domain/floorMachines";
import { floorRuns, type FloorRun } from "@/lib/domain/floorMotion";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { FLOOR_REPLAY_DAYS } from "@/lib/domain/floorAsOf";
import { journeyRoutes, type FloorJourney } from "@/lib/domain/floorJourney";
import { floorBottleneck, floorQueues, queueDaysWords, type FloorQueue } from "@/lib/domain/floorQueue";
import { FLOOR_WAIT_STEPS, daysWords, floorWaitStepLabel } from "@/lib/domain/floorList";
import { formatDayShort, formatQty } from "@/lib/domain/format";
import { orderHref } from "@/lib/domain/links";
import { LINE_LABEL, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { FLOOR_FINISHES, FLOOR_FINISH_COLOR, FLOOR_FINISH_LABEL, FLOOR_PLAN, FLOOR_STOP_LABEL, FLOOR_WAITS, FLOOR_WAIT_COLOR, FLOOR_WAIT_LABEL, FLOOR_WAIT_UNKNOWN, FLOOR_ZONES, lotColor, lotFinishWords, type FloorDeliveredDay, type FloorLook, FLOOR_ZONE_COLOR, FLOOR_ZONE_HOLDS, FLOOR_ZONE_LABEL, NO_3D_FLOOR, layFloor, lotMatches, lotOrderKey as orderKey, ralHex, zoneSummaries, type FloorLot, type FloorZone } from "@/lib/domain/floor3d";
import type { FloorPick } from "@/components/Floor3D";

// The 3D FLOOR (/floor): the plant in 3D beside the list of what stands in
// it. Each bay holds the pieces it has finished and the next has not taken;
// pick a bay, on the floor or in the list, and the camera flies to it and the
// table lists its lots; pick a piece or an order and every piece of that
// order lights up wherever it stands — where the order is now. Each lot says
// how long its oldest piece has stood in its bay (the ledger's dated records):
// the hourglass colours the pieces by it, and the Waited filter lights only
// the ones that have stood so long. Read only: the figures are the Plan Trackers'.

const Floor3D = dynamic(() => import("@/components/Floor3D"), {
  ssr: false,
  loading: () => <div className="model-canvas model-canvas-msg">Loading the floor…</div>,
});

/** How often the page reads the floor again: every two minutes while it is on screen, not at all out of sight. */
const REFRESH = { visibleMs: 120_000, hiddenMs: null };

/** A value as it was last read, kept while a new reading says the same: nothing downstream is worked out or drawn again. */
function useSteady<T>(value: T): T {
  const said = JSON.stringify(value);
  return useMemo(() => JSON.parse(said) as T, [said]);
}

export function Floor3DClient({ lots: read, delivered, deliveredToday, capacity, journeys, todayISO, asOfISO, nowISO, machines: machinesRead, planned, crew: crewRead }: {
  lots: FloorLot[];
  /** The pieces of the open orders already delivered, a line — what the trailers took. */
  delivered: Record<ProductLine, number>;
  /** What they delivered today, a line. */
  deliveredToday: Record<ProductLine, FloorDeliveredDay>;
  /** Each bay's man-hours a working day, by its stage's name: what the work waiting for it is measured against. */
  capacity: Record<string, number>;
  /** The journey of each order with a piece on the floor, by its key: its parts through their stages, and its first promised day. */
  journeys: Record<string, FloorJourney>;
  /** The day the floor is shown on: today, or the earlier day asked for. */
  todayISO: string;
  /** The earlier day the floor is shown as it stood at the end of — null for the floor as it is now. */
  asOfISO: string | null;
  /** The factory's day now: how far the day shown can be stepped. */
  nowISO: string;
  /** The machines as the records have them now — null for an account that does not see the Machines worklist. */
  machines: FloorMachine[] | null;
  /** Whether the machines are planned: without it only the stops are known. */
  planned: boolean;
  /** The people each bay has in today — null for a bay whose roster is not saved yet, and altogether for an account that does not see Shifts. */
  crew: Record<FloorZone, number | null> | null;
}) {
  // a reading that says what the last one said keeps the last one's lots: nothing is laid or drawn again
  const all = useSteady(read);
  const machines = useSteady(machinesRead);
  const crew = useSteady(crewRead);
  // what lights the machines' lamps, and the paint each paint line is on
  // (kept while they say the same: an open stop's hours grow with every reading, the lamps do not change)
  const lamps = useSteady(machineStates(machines ?? []));
  const linePaint = useSteady(Object.fromEntries((machines ?? []).map((m) => [m.code, ralHex(m.ral)])));
  // the list beside the stage: the pieces standing, or the machines
  const [list, setList] = useState<"pieces" | "machines">("pieces");
  const showMachines = machines !== null && list === "machines";
  // the machines with a stop open on them — none known to an account that does not see them
  const stopped = machines ? machines.filter((m) => m.state === "down").length : null;
  const router = useRouter();
  const [q, setQ] = useState("");
  const [lines, setLines] = useState<Record<ProductLine, boolean>>({ TR: true, LV: true });
  const [zone, setZone] = useState<FloorZone | null>(null);
  // only the lots whose oldest piece has stood so many days — 0 for every lot
  const [minWait, setMinWait] = useState(0);
  // the order picked: every piece of it lights up, wherever it stands
  const [orderPicked, setOrder] = useState<string | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  // the pieces as they really look, each in its product's colour, or by how long they have stood
  const [look, setLook] = useState<FloorLook>("real");
  // the floor moves unless the device asks for less motion, or it is switched off
  const lessMotion = useLessMotion();
  const [motion, setMotion] = useState<boolean | null>(null);
  const animate = motion ?? !lessMotion;
  // a press of "back to the whole floor" bumps it
  const [view, setView] = useState(0);
  const canDraw = useWebgl() && !failed;

  // a wall screen stays current: the floor is read again while the page is in view
  // — an earlier day's floor does not change
  useEffect(() => (asOfISO ? undefined : startPoll(() => router.refresh(), REFRESH, REFRESH.visibleMs)), [router, asOfISO]);
  // what the page calls the day shown, and the floor on it
  const dayWord = asOfISO ? "that day" : "today";
  const floorTitle = asOfISO ? `The floor at the end of ${formatDayShort(asOfISO)}` : "The floor now";

  // the wall screen: the stage alone fills the window, the day's figures over it in large, and the camera goes
  // round the bays by itself — Esc, or leaving full screen, puts the page back
  const [wall, setWall] = useState(false);
  // it shows the whole floor: a bay or an order picked on the page is let go, so nothing stays dimmed or filtered behind it
  const toggleWall = () => {
    setZone(null);
    setOrder(null);
    setWall((on) => !on);
  };
  useEffect(() => {
    if (!wall) return;
    const root = document.documentElement;
    root.classList.add("floor-walled");
    // full screen where the browser gives it; the window filled either way
    root.requestFullscreen?.().catch(() => {});
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setWall(false); };
    const onFull = () => { if (!document.fullscreenElement) setWall(false); };
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFull);
    return () => {
      root.classList.remove("floor-walled");
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFull);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
  }, [wall]);
  const fail = useCallback(() => setFailed(true), []);

  const lots = useMemo(() => all.filter((l) => lines[l.line]), [all, lines]);
  // other lots (a line left out, the floor read again): the lot under the pointer is no longer that one
  const [seen, setSeen] = useState(lots);
  if (seen !== lots) {
    setSeen(lots);
    setHot(null);
  }
  const laid = useMemo(() => layFloor(FLOOR_PLAN, lots), [lots]);
  const colors = useMemo(() => lots.map((l) => lotColor(l, look)), [lots, look]);
  const zones = useMemo(() => zoneSummaries(lots), [lots]);
  // the work waiting for each bay, of the lines shown, and the bay it holds up the most
  const queues = useMemo(() => floorQueues(lots, capacity), [lots, capacity]);
  const bottleneck = useMemo(() => floorBottleneck(queues), [queues]);
  const labels = useMemo(
    () => Object.fromEntries(zones.map((z) => [z.zone, `${FLOOR_ZONE_LABEL[z.zone]} · ${formatQty(z.pieces)}${z.zone === bottleneck ? " · bottleneck" : ""}`])) as Record<FloorZone, string>,
    [zones, bottleneck],
  );
  // the lots the table lists: the bay picked, and what the search finds
  const rows = useMemo(
    () => lots.flatMap((l, i) => ((!zone || l.zone === zone) && lotMatches(l, q) && (!minWait || (l.ageDays ?? -1) >= minWait) ? [{ l, i }] : [])),
    [lots, zone, q, minWait],
  );
  const picked = useMemo(() => (orderPicked ? lots.filter((l) => orderKey(l) === orderPicked) : []), [lots, orderPicked]);
  const head = picked[0] ?? null;
  // the lanes the picked order's pieces on the floor take next — drawn on the floor
  const path = useMemo(() => journeyRoutes(FLOOR_PLAN.routes, picked), [picked]);
  // the orders with a piece standing on the floor: the ones a click can light
  const onFloor = useMemo(() => new Set(lots.map(orderKey)), [lots]);
  // an order with no piece left on the floor (or its line left out) lights nothing
  const order = head ? orderPicked : null;
  // its parts through their stages, on its card
  const journey = order ? journeys[order] ?? null : null;
  const lit = useMemo(() => {
    if (order) return new Set(lots.flatMap((l, i) => (orderKey(l) === order ? [i] : [])));
    return zone || q.trim() || minWait ? new Set(rows.map((r) => r.i)) : null;
  }, [lots, rows, order, zone, q, minWait]);

  // the lanes with work: every lane whose bay holds pieces bound for its end — of the lots lit, when some are —
  // shared between the plant's two forklifts (the same work keeps what they carry: a search that changes none of it rebuilds nothing)
  const runsNow = JSON.stringify(floorRuns(FLOOR_PLAN.routes, lots, lit));
  const runs = useMemo(() => JSON.parse(runsNow) as FloorRun[], [runsNow]);

  const pick = useCallback((p: FloorPick) => {
    if (!p) return setOrder(null);
    if ("zone" in p) return setZone((z) => (z === p.zone ? null : p.zone));
    const key = orderKey(lots[p.lot]);
    setOrder((o) => (o === key ? null : key));
  }, [lots]);
  const pieces = zones.reduce((s, z) => s + z.pieces, 0);
  const orders = new Set(lots.map(orderKey)).size;
  // of the lines shown, like the figures beside it
  const gone = PRODUCT_LINES.reduce((n, line) => n + (lines[line] ? delivered[line] : 0), 0);
  const goneToday = PRODUCT_LINES.reduce((n, line) => n + (lines[line] ? deliveredToday[line].pieces : 0), 0);
  // the pieces that have stood a week and more
  const late = lots.reduce((n, l) => n + l.late, 0);
  const thinned = rows.some((r) => laid.drawn[r.i] < r.l.qty);
  const tip = hot !== null ? lots[hot] : null;
  // the colours' key, while the scene draws them: the finishes', or the waits'
  const legend = !canDraw || look === "product" ? null
    // a lot is coloured by its oldest piece; one no dated record tells of is named so, where there is one
    : look === "wait" ? [...FLOOR_WAITS.map((w) => ({ key: w as string, color: FLOOR_WAIT_COLOR[w], label: FLOOR_WAIT_LABEL[w] })), ...(lots.some((l) => l.ageDays === null) ? [{ key: "unknown", ...FLOOR_WAIT_UNKNOWN }] : [])]
    : FLOOR_FINISHES.map((f) => ({ key: f, color: FLOOR_FINISH_COLOR[f], label: FLOOR_FINISH_LABEL[f] }));
  const exportRows = useMemo(() => (showMachines ? {
    sheetName: "3D Floor — machines",
    rows: (machines ?? []).filter((m) => !zone || m.zone === zone).map((m) => ({ Machine: m.code, Name: m.name, Bay: m.zone ? FLOOR_ZONE_LABEL[m.zone] : "", Now: m.state ? MACHINE_STATE_LABEL[m.state] : "", "Stopped for": m.stop ? stopDurationLabel(m.stop.hours) : "", Why: m.stop?.reason ?? "", "On it": m.running.map((r) => r.label).join(", "), Paint: m.ral ? `RAL ${m.ral}` : "", "Done today": m.doneToday || "", Crew: m.crew ?? "" })),
  } : {
    sheetName: asOfISO ? `3D Floor ${asOfISO}` : "3D Floor",
    // an earlier day's sheet says so on every row: its file is named for the day it was taken
    rows: rows.map(({ l }) => ({ ...(asOfISO ? { "As it stood at the end of": asOfISO } : {}), Bay: FLOOR_ZONE_LABEL[l.zone], Line: LINE_LABEL[l.line], MO: l.mo, BOM: l.bom, SOI: l.soi ?? "", "Size / type": l.spec ?? "", Part: l.part, Pieces: l.qty, Finish: lotFinishWords(l).finish, Paint: lotFinishWords(l).paint ?? "", "Goes next to": FLOOR_STOP_LABEL[l.next], "Standing since": l.sinceISO ?? "", "Waited (days)": l.ageDays ?? "", "A week and more (pcs)": l.late || "", Urgent: l.urgent ? "Yes" : "", "On hold": l.onHold ? "Yes" : "" })),
  }), [rows, showMachines, machines, zone, asOfISO]);

  return (
    <div>
      <div className="no-print toolbar toolbar-row">
        <SearchBox value={q} onChange={setQ} placeholder="Search MO / BOM / SOI…" share />
        {PRODUCT_LINES.map((line) => (
          <IconToggle key={line} label={`${LINE_LABEL[line]} — shown on the floor`} icon={LINE_ICON[line]} pressed={lines[line]} onClick={() => setLines((s) => ({ ...s, [line]: !s[line] }))} />
        ))}
        <FilterSelect
          label="Waited" value={minWait ? String(minWait) : ""} onChange={(v) => setMinWait(Number(v) || 0)}
          options={FLOOR_WAIT_STEPS.map((n) => ({ value: String(n), label: floorWaitStepLabel(n) }))}
          title="How long the oldest piece of a lot has stood in its bay since the bay recorded it"
        />
        <IconToggle label="Colour by product" icon={Palette} pressed={look === "product"} onClick={() => setLook(look === "product" ? "real" : "product")} />
        <IconToggle label="Colour each lot by how long its oldest piece has stood in its bay" icon={Hourglass} pressed={look === "wait"} onClick={() => setLook(look === "wait" ? "real" : "wait")} />
        <IconToggle label="Move the floor — the forklifts, the cranes, the paint lines" icon={Forklift} pressed={animate} onClick={() => setMotion(!animate)} />
        {/* the day shown: today, or an earlier day's end — the shift log's own day control */}
        <UrlDateSlicer
          inline encoding="day" mode="day" from={todayISO} to={todayISO} min={addDaysISO(nowISO, -FLOOR_REPLAY_DAYS)} max={nowISO} today={nowISO}
          presets={["today", "yesterday"]} hrefFor={(day) => (day && day !== nowISO ? `/floor?day=${day}` : "/floor")}
        />
        {canDraw && <IconToggle label="Wall screen — the floor alone, its figures in large, the camera going round the bays" icon={MonitorPlay} pressed={wall} onClick={toggleWall} />}
        <span className="ms-auto flex flex-wrap items-center gap-2">
          <TableExport rows={exportRows} />
          {machines !== null && machines.length > 0 && (
            <nav className="seg" aria-label="The list beside the floor">
              <button type="button" className={`seg-icon ${showMachines ? "" : "on"}`} aria-pressed={!showMachines} onClick={() => setList("pieces")} title="Pieces standing on the floor" aria-label="Pieces standing on the floor"><Boxes size={16} aria-hidden /></button>
              <button type="button" className={`seg-icon ${showMachines ? "on" : ""}`} aria-pressed={showMachines} onClick={() => setList("machines")} title="Machines — what each is doing now" aria-label="Machines — what each is doing now"><Cog size={16} aria-hidden /></button>
            </nav>
          )}
        </span>
      </div>

      <PrintScope parts={[zone && `Bay: ${FLOOR_ZONE_LABEL[zone]}`, q.trim() && `Search: ${q.trim()}`, minWait > 0 && `Waited ${floorWaitStepLabel(minWait)}`, asOfISO && `As it stood at the end of ${formatDayShort(asOfISO)}`, ...PRODUCT_LINES.map((line) => !lines[line] && `${LINE_LABEL[line]} left out`)]} />

      {asOfISO && (
        <p className="model-note" role="status">
          The floor as the open orders&apos; records had it at the end of <b>{formatDayShort(asOfISO)}</b> — an order closed since is not shown, and the machines and the people are today&apos;s alone.
        </p>
      )}

      <div className={`model-layout floor-layout ${wall ? "floor-wall" : ""}`}>
        <div className="model-stage no-print">
          {canDraw ? (
            <Floor3D
              pieces={laid.pieces}
              colors={colors}
              runs={runs}
              animate={animate}
              lit={lit}
              hot={hot}
              zone={zone}
              labels={labels}
              view={view}
              machines={lamps}
              crew={crew}
              linePaint={linePaint}
              path={path}
              tour={wall}
              doorNote={goneToday > 0 ? `${formatQty(goneToday)} ${dayWord}` : null}
              onPick={pick}
              onHover={setHot}
              onFail={fail}
              label={`The plant's floor and the finished pieces standing in each bay: ${zones.map((z) => `${FLOOR_ZONE_LABEL[z.zone]} ${z.pieces}`).join("; ")}`}
            />
          ) : (
            <div className="model-canvas model-canvas-msg">{NO_3D_FLOOR}</div>
          )}
          {tip && (
            <div className="model-tip" aria-hidden>
              <span className="model-swatch" style={{ background: colors[hot ?? 0] }} />
              <b>{formatQty(tip.qty)} {tip.part}</b>
              <span className="text-muted">{[tip.mo, tip.bom, FLOOR_ZONE_LABEL[tip.zone], tip.ageDays !== null ? `stood ${daysWords(tip.ageDays)}` : null].filter(Boolean).join(" · ")}</span>
            </div>
          )}
          {wall && (
            <div className="floor-wall-bar">
              <KpiStrip tight label={floorTitle}>
                <Kpi label="Pieces" value={pieces} />
                <Kpi label="A week and more" value={late} tone={late > 0 ? "text-bad-fg" : ""} />
                <Kpi label={`Delivered ${dayWord}`} value={goneToday} />
                <Kpi label="Bottleneck" value={bottleneck ? FLOOR_ZONE_LABEL[bottleneck] : "—"} tone={bottleneck ? "text-bad-fg" : ""} />
                {stopped !== null && <Kpi label="Machines stopped" value={stopped} tone={stopped > 0 ? "text-bad-fg" : ""} />}
              </KpiStrip>
              <button type="button" className="icon-btn" onClick={() => setWall(false)} title="Back to the page (Esc)" aria-label="Back to the page (Esc)"><X size={16} aria-hidden /></button>
            </div>
          )}
          {canDraw && (
            <button type="button" className="model-reset" onClick={() => { setZone(null); setView((v) => v + 1); }} title="Back to the whole floor" aria-label="Back to the whole floor">
              <Focus size={16} aria-hidden />
            </button>
          )}
          {legend && (
            <ul className="model-legend" aria-label="What the pieces' colours say">
              {legend.map((x) => (
                <li key={x.key}><span className="model-swatch" style={{ background: x.color }} aria-hidden />{x.label}</li>
              ))}
            </ul>
          )}
          <p className="model-hint">Drag to move · right-drag or two fingers to turn · scroll or pinch to zoom · arrow keys · click a bay or a piece</p>
        </div>

        <aside className="model-side" aria-label="What stands on the floor">
          <KpiStrip tight label={floorTitle} className="shrink-0">
            <Kpi label="Pieces" sub="Finished pieces standing in a bay, waiting for the next" value={pieces} />
            <Kpi label="Orders" sub="Open orders with a piece on the floor" value={orders} />
            <Kpi label="A week and more" sub="Pieces that have stood in their bay a week and more since it recorded them" value={late} tone={late > 0 ? "text-bad-fg" : ""} />
            <Kpi label="Delivered" sub={`Pieces of the open orders already delivered — what the trailers took; ${formatQty(goneToday)} of them ${dayWord}`} value={gone} />
          </KpiStrip>

          <ul className="model-parts floor-bays no-print" aria-label="The bays">
            {zones.map((z) => (
              <li key={z.zone}>
                <button type="button" className="model-part" aria-pressed={zone === z.zone} onClick={() => setZone(zone === z.zone ? null : z.zone)} title={FLOOR_ZONE_HOLDS[z.zone]}>
                  <span className="model-swatch" style={{ background: FLOOR_ZONE_COLOR[z.zone] }} aria-hidden />
                  <span className="min-w-0">
                    <span className="block font-semibold">{FLOOR_ZONE_LABEL[z.zone]}</span>
                    <span className="block text-muted truncate">{z.parts.length ? z.parts.slice(0, 3).map((p) => `${formatQty(p.pieces)} ${p.part}`).join(" · ") : "Nothing waiting"}</span>
                    <QueueLine queue={queues[z.zone]} bottleneck={z.zone === bottleneck} />
                  </span>
                  <span className="ms-auto text-end tabnum whitespace-nowrap">
                    <b>{formatQty(z.pieces)}</b>
                    <span className="block text-muted">{crew && crew[z.zone] !== null && <span title="People in today, by the shift log">{crew[z.zone]} in · </span>}{z.orders} {z.orders === 1 ? "order" : "orders"}{z.oldestDays !== null && <> · <WaitDays days={z.oldestDays} words={`The longest a piece has stood here: ${daysWords(z.oldestDays)}`} /></>}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {head && (
            <section className="model-order no-print" aria-label={`Order ${head.mo} on the floor`}>
              <div className="flex flex-wrap items-center gap-x-2">
                <Link href={orderHref({ mo: head.mo, line: head.line })} className="font-mono font-bold text-brand-ink hover:underline" title="Open the order on the Plan Tracker"><MoCode mo={head.mo} /></Link>
                {head.urgent && <IconTag kind="urgent" />}
                {head.onHold && <IconTag kind="hold" />}
                <button type="button" className="icon-btn ms-auto" onClick={() => setOrder(null)} aria-label="Light every order again" title="Light every order again"><X size={14} aria-hidden /></button>
              </div>
              <p className="text-muted">
                {[LINE_LABEL[head.line], head.bom ? `BOM ${head.bom}` : null, head.spec, head.soi ? `SOI ${head.soi}` : null].filter(Boolean).join(" · ")}
              </p>
              <ul className="model-chips" aria-label="Where the order's pieces stand">
                {FLOOR_ZONES.map((z) => {
                  const here = picked.filter((l) => l.zone === z);
                  return here.length > 0 && (
                    <li key={z} className="model-chip"><span className="model-swatch" style={{ background: FLOOR_ZONE_COLOR[z] }} aria-hidden /><b>{FLOOR_ZONE_LABEL[z]}</b> {here.map((l) => `${formatQty(l.qty)} ${l.part}`).join(", ")}</li>
                  );
                })}
              </ul>
              {journey && <JourneyCard journey={journey} todayISO={todayISO} />}
            </section>
          )}

          {showMachines ? (
            <FloorMachinesList machines={machines} zone={zone} planned={planned} order={order} onOrder={setOrder} onFloor={onFloor} />
          ) : rows.length === 0 ? (
            all.length === 0
              ? <EmptyState compact icon={PackageOpen} title="Nothing stands on the floor" hint="A piece shows here once a department records it, until the next department records it." />
              : <EmptyState compact icon={SearchX} title="No pieces match" hint={q.trim() && minWait ? "No order with those letters has a piece that has stood here that long — clear the search or the Waited filter." : q.trim() ? "No order with those letters has a piece standing here — clear the search or pick another bay." : minWait ? "No piece has stood here that long — clear the Waited filter or pick another bay." : "Nothing is waiting in this bay."} />
          ) : (
            <>
              <TableFrame enlarge={false}>
                <table className="w-full text-sm" aria-label={zone ? `${FLOOR_ZONE_LABEL[zone]} — the pieces standing there` : "The pieces standing on the floor"}>
                  <thead>
                    <tr>
                      {!zone && <Th label="Bay" full="The bay the pieces stand in — the last department that finished them" />}
                      <Th label="Order" />
                      <Th label="Part" />
                      <Th label="Pcs" full="Pieces standing there" num />
                      <Th label="Waited" full="How long the oldest of them has stood in its bay since the bay recorded it" num />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ l, i }) => (
                      <tr key={`${l.zone}|${l.line}|${l.mo}|${l.part}`} className={`border-t ${orderKey(l) === order ? "bg-brand-light" : ""}`} onMouseEnter={() => setHot(i)} onMouseLeave={() => setHot(null)}>
                        {!zone && <td className="px-2 py-1.5 whitespace-nowrap">{FLOOR_ZONE_LABEL[l.zone]}</td>}
                        <td className="px-2 py-1.5">
                          <span className="flex items-center gap-1">
                            <IconTagSlot>{l.urgent ? <IconTag kind="urgent" /> : l.onHold ? <IconTag kind="hold" /> : null}</IconTagSlot>
                            <button type="button" className="print-as-text font-mono font-semibold text-brand-ink hover:underline text-start" aria-pressed={orderKey(l) === order} onClick={() => setOrder(orderKey(l) === order ? null : orderKey(l))} onFocus={() => setHot(i)} onBlur={() => setHot(null)} title="Light this order's pieces wherever they stand">
                              <MoCode mo={l.mo} />
                            </button>
                          </span>
                          {(l.bom || l.spec) && <span className="block text-muted text-xs ps-6">{[l.bom, l.spec].filter(Boolean).join(" · ")}</span>}
                        </td>
                        <td className="px-2 py-1.5">
                          <span className="inline-flex items-center gap-1.5"><ProductSwatch product={l.product} className="model-swatch" />{l.part}</span>
                        </td>
                        <td className="px-2 py-1.5 text-right tabnum font-semibold">{formatQty(l.qty)}</td>
                        <td className="px-2 py-1.5 text-right">
                          {l.ageDays === null ? <span className="text-muted">—</span> : <WaitDays days={l.ageDays} zero={asOfISO ? "That day" : undefined} words={l.ageDays === 0 ? `Recorded here ${dayWord}` : `The oldest piece has stood here ${daysWords(l.ageDays)}${l.sinceISO ? ` — since ${formatDayShort(l.sinceISO)}` : ""}${l.late > 0 ? `; ${formatQty(l.late)} of the ${formatQty(l.qty)} a week and more` : ""}`} badge />}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableFrame>
              {thinned && canDraw && <p className="model-note no-print">A crowded bay draws fewer pieces than it holds — the figures here are the real ones.</p>}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

/** The work waiting FOR a bay, on its card: the pieces standing before it and bound for it, and the days of its
 *  work they are worth — the floor's bottleneck standing out. Nothing while nothing waits for it. */
function QueueLine({ queue, bottleneck }: { queue: FloorQueue; bottleneck: boolean }) {
  if (queue.pieces === 0) return null;
  const words = queue.days === null
    ? "Pieces finished before this bay and waiting for it — no standard time or capacity figure prices them"
    : `Pieces finished before this bay and waiting for it: ${Math.round(queue.hours)} standard hours of its work${queue.unpriced > 0 ? ` (${formatQty(queue.unpriced)} of them have no standard time)` : ""}`;
  return (
    <span className={`block truncate ${bottleneck ? "text-bad-fg font-semibold" : "text-muted"}`} title={words}>
      {bottleneck && "Bottleneck — "}{formatQty(queue.pieces)} waiting for it{queue.days !== null && ` · ${queueDaysWords(queue.days)} of work`}
    </span>
  );
}

/** An order's journey on its card: the day the weekly plans first promise it, and each of its parts through the
 *  journey's stages — the pieces each stage has recorded, of how many are made here. */
function JourneyCard({ journey, todayISO }: { journey: FloorJourney; todayISO: string }) {
  const late = journey.dueISO !== null && journey.dueISO < todayISO;
  return (
    <div className="floor-journey">
      {journey.dueISO && (
        <p className={late ? "text-bad-fg font-semibold" : "text-muted"} title="The first day a weekly plan promises this order">
          First promised {formatDayShort(journey.dueISO)}{late ? " — past" : ""}
        </p>
      )}
      <table className="w-full" aria-label="The order's parts through their stages: pieces recorded at each, of how many are made here">
        <thead>
          <tr>
            <th scope="col" className="text-start font-medium text-muted">Part</th>
            {journey.stages.map((s) => <th key={s.key} scope="col" className="text-end font-medium text-muted">{s.label}</th>)}
            <th scope="col" className="text-end font-medium text-muted" title="The pieces of the part made here">Of</th>
          </tr>
        </thead>
        <tbody>
          {journey.parts.map((p) => (
            <tr key={p.part} className="border-t">
              <th scope="row" className="text-start font-normal">{p.part}</th>
              {journey.stages.map((s, i) => {
                const done = p.cells[i];
                // a stage the part does not pass
                if (done === null) return <td key={s.key} className="text-end text-muted" aria-label={`${s.label}: not on its way`}>·</td>;
                return <td key={s.key} className={`text-end tabnum ${done >= p.required && p.required > 0 ? "text-ok-fg font-semibold" : done === 0 ? "text-muted" : ""}`}>{formatQty(done)}</td>;
              })}
              <td className="text-end tabnum font-semibold">{formatQty(p.required)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
