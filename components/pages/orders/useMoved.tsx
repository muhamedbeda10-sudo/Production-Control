"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "hadi-ui";
import { lookAtOrders } from "@/app/prefs/actions";
import { useAddress } from "@/components/pages/useAddress";
import { formatDateTime, formatFigure } from "@/lib/domain/format";
import type { PageDay } from "@/lib/domain/pageDay";
import type { Moved } from "@/lib/server/panel/moved";
import { moKey, type Move } from "@/lib/tracking/movedSince";
import { RowMark } from "../RowMark";

/** One read serves the lists opened after each other within a minute: the look is the visit's, not a list's. */
const FRESH_MS = 60_000;
let kept: { at: number; of: Promise<Moved | null> } | null = null;
function readMoved(seen: boolean): Promise<Moved | null> {
  if (!seen && kept && Date.now() - kept.at < FRESH_MS) return kept.of;
  // a list without its marks is still the list: a read that fails shows none
  const of = lookAtOrders({ seen }).then((r) => (r.ok ? r.data : null)).catch(() => null);
  kept = { at: Date.now(), of };
  return of;
}

export interface MovedOf<T> { /** The bar over the list, or nothing where nothing moved. */ bar: ReactNode; /** The list, or the orders that moved alone when that is picked. */ rows: T[]; /** Under an order's name: what it was and what it is. */ cell: (mo: string) => ReactNode }

/** What moved on a list's orders since the person last looked (ADR 0145): only those light up, the old figure beside the
 *  new one. On the newest day alone: an older one does not move. */
export function useMoved<T extends { mo: string }>(all: T[], d: PageDay): MovedOf<T> {
  const [came, setCame] = useState<Moved | null>(null), [only, setOnly] = useAddress("moved"), newest = d.day === d.newest;
  useEffect(() => { let on = true; if (newest) void readMoved(false).then((m) => { if (on) setCame(m); }); return () => { on = false; }; }, [newest, d]);
  return useMemo(() => {
    const moves = newest && came ? came.moves : {}, of = (mo: string): Move[] | undefined => (Object.hasOwn(moves, moKey(mo)) ? moves[moKey(mo)] : undefined);
    const orders = new Set(all.map((r) => moKey(r.mo))), moved = [...orders].filter((mo) => of(mo)).length, picked = only === "1" && moved > 0;
    return {
      rows: picked ? all.filter((r) => of(r.mo)) : all,
      cell: (mo) => { const list = of(mo); return list && <MovedWords list={list} />; },
      bar: moved > 0 && came && (
        <div className="moved-bar" role="status">
          <span><b>{formatFigure(moved)} of {formatFigure(orders.size)}</b> {orders.size === 1 ? "order" : "orders"} moved since you last looked, {formatDateTime(came.since)}</span>
          <Button aria-pressed={picked} onClick={() => setOnly(picked ? "" : "1")}>{picked ? "Show all" : "Only those"}</Button>
          <Button variant="quiet" onClick={() => { setOnly(""); void readMoved(true).then(setCame); }}>I have seen them</Button>
        </div>
      ),
    };
  }, [all, came, newest, only, setOnly]);
}

/** How many components an order's row names; the rest are counted. */
const NAMED = 2;
function MovedWords({ list }: { list: readonly Move[] }) {
  return (
    <span className="moved-words">
      <RowMark is="moved" />
      {list.slice(0, NAMED).map((m) => <span key={m.part} data-back={m.back || undefined}>{m.part} {m.was && <><s>{m.was}</s><ArrowRight size={13} aria-label="now" /></>}<b>{m.now}</b></span>)}
      {list.length > NAMED && <span>and {formatFigure(list.length - NAMED)} more</span>}
    </span>
  );
}
