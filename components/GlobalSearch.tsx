"use client";

import { isPlanningHref } from "@/lib/domain/planning";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Boxes, ClipboardList, History, Layers, PanelsTopLeft, Route, Search, Table2, type LucideIcon } from "lucide-react";
import { Modal } from "@/components/Modal";
import { EmptyState } from "@/components/primitives";
import { findOnTracker } from "@/components/FilterControls";
import {
  DEST_LABEL, OPEN_SEARCH_EVENT, SEARCH_MIN, readRecent, searchHits, withRecent,
  type SearchAccess, type SearchCode, type SearchDest, type SearchHit, type SearchMaterial, type SearchOrder, type SearchPage, type SearchTarget,
} from "@/lib/domain/globalSearch";

// The search that opens from anywhere: Ctrl+K (⌘K on a Mac), the bar's
// magnifier, or the AI ring's Search tile. Type a few letters of an MO, a code (BOM), an SOI, a customer,
// a material or a page's name; the arrows walk the list and Enter opens the
// line — an order or a code on its Plan Tracker, searched for it (the trace
// for an account that does not see the tracker), a material on the Material
// tab's entries or the store's count, a page where it is. The other screens a
// line can open on are the icons at its end (Ctrl+Enter takes the first).
// Opened empty, it offers the last lines opened from it (kept in this
// browser). The pages are the ones this account's bar and drawer list
// (components/AppNav.tsx hands them in); the rest comes from app/api/search.

const KIND: Record<SearchHit["kind"], { icon: LucideIcon; label: string }> = {
  page: { icon: PanelsTopLeft, label: "Pages" },
  bom: { icon: Boxes, label: "Codes" },
  order: { icon: ClipboardList, label: "Orders" },
  material: { icon: Layers, label: "Materials" },
};
const DEST_ICON: Record<SearchDest, LucideIcon> = { page: PanelsTopLeft, tracker: Table2, trace: Route, material: Layers };
/** Where this browser keeps the last lines an account opened from the search —
 *  each account its own: a line can carry a customer not every account reads. */
const recentKey = (userId: number) => `gs:recent:${userId}`;
/** The registry is asked once typing pauses, not on every letter. */
const SETTLE_MS = 200;

export function useGlobalSearch(pages: SearchPage[], userId: number): { show: () => void; modal: React.ReactNode } {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // the key's place on the keyboard, so it answers under an Arabic layout too
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyK") {
        e.preventDefault();
        setOpen(true);
      }
    };
    // the AI ring's Search tile asks for it by an event
    const onAsk = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, onAsk);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SEARCH_EVENT, onAsk);
    };
  }, []);
  return { show: () => setOpen(true), modal: open ? <SearchBox pages={pages} userId={userId} onClose={() => setOpen(false)} /> : null };
}

type Found = { q: string; orders: SearchOrder[]; codes: SearchCode[]; materials: SearchMaterial[]; can: SearchAccess; failed: boolean };
const NOTHING: Found = { q: "", orders: [], codes: [], materials: [], can: {}, failed: false };
const hitsOf = (pages: SearchPage[], f: Found, q: string) => searchHits(pages, f.orders, f.codes, q, f.materials, f.can);

function storedRecent(userId: number): SearchHit[] {
  try { return readRecent(localStorage.getItem(recentKey(userId))); } catch { return []; }
}

function SearchBox({ pages, userId, onClose }: { pages: SearchPage[]; userId: number; onClose: () => void }) {
  const router = useRouter();
  const id = useId();
  const [text, setText] = useState("");
  // what the registry answered, with the text it answered for
  const [found, setFound] = useState<Found>(NOTHING);
  // the last lines opened from here, offered while nothing is typed
  const [recent] = useState(() => storedRecent(userId));
  const [at, setAt] = useState(0);
  // Enter pressed before the answer landed: the text it was pressed on, and whether with Ctrl
  const enterFor = useRef<{ q: string; other: boolean } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const q = text.trim();
  const asks = q.length >= SEARCH_MIN;

  /** Open a line on its own screen — or, `other`, on the first of its other
   *  screens (Ctrl+Enter), its own when it has no other. */
  const open = (h: SearchHit, other: boolean) => go(h, other ? h.also[0] : undefined);
  const go = (h: SearchHit, t: SearchTarget = h) => {
    // the tracker's filters live in the browser: its sheet opens searched for the line
    if (t.find) findOnTracker(t.find.line, t.find.text, t.find.closed);
    try { localStorage.setItem(recentKey(userId), JSON.stringify(withRecent(recent, h))); } catch { /* storage unavailable — nothing is remembered */ }
    onClose();
    // the planner is another app under this address: the browser loads it whole
    if (isPlanningHref(t.href)) window.location.assign(t.href);
    else router.push(t.href);
  };

  useEffect(() => {
    if (!asks) return;
    const stop = new AbortController();
    const land = (f: Found) => {
      setFound(f);
      setAt(0);
      // the Enter that came first opens the best line of the answer
      const asked = enterFor.current;
      enterFor.current = null;
      const first = asked?.q === q ? hitsOf(pages, f, q)[0] : undefined;
      if (first) open(first, asked!.other);
    };
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: stop.signal })
        .then(async (r) => {
          const data = r.ok ? ((await r.json()) as Partial<Found>) : null;
          land({ q, orders: data?.orders ?? [], codes: data?.codes ?? [], materials: data?.materials ?? [], can: data?.can ?? {}, failed: !data });
        })
        .catch(() => { if (!stop.signal.aborted) land({ ...NOTHING, q, failed: true }); });
    }, SETTLE_MS);
    return () => { clearTimeout(t); stop.abort(); };
    // `pages` and `go` are read when the answer lands, not what asks again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, asks]);

  // the last answer keeps showing, filtered by what is typed now, until the next one lands
  const hits = useMemo(() => (q ? hitsOf(pages, asks ? found : NOTHING, q) : recent), [pages, found, q, asks, recent]);
  const waiting = asks && found.q !== q;
  const on = Math.max(0, Math.min(at, hits.length - 1));
  const onKey = hits[on]?.key;

  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [onKey]);

  const cur = hits[on];
  return (
    <Modal icon={Search} title="Search" sub="An MO, a code (BOM), an SOI, a customer, a material or a page" onClose={onClose} width="max-w-xl">
      <input
        type="search"
        value={text}
        onChange={(e) => { setText(e.target.value); setAt(0); enterFor.current = null; }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.max(0, Math.min(on + 1, hits.length - 1))); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(on - 1, 0)); }
          else if (e.key === "Enter") {
            e.preventDefault();
            // Ctrl+Enter (⌘ on a Mac): the line's other screen
            const other = e.ctrlKey || e.metaKey;
            // the answer is still on its way: it opens its best line when it lands
            if (waiting) enterFor.current = { q, other };
            else if (cur) open(cur, other);
          }
        }}
        placeholder="Search MO, BOM, SOI, customer, material or page…"
        className="ctl w-full"
        role="combobox"
        aria-label="Search"
        aria-expanded={hits.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={cur ? `${id}-${on}` : undefined}
        aria-describedby={cur ? `${id}-keys` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
      />
      <p className="sr-only" role="status">
        {waiting ? "Searching…" : q ? `${hits.length} result${hits.length === 1 ? "" : "s"}` : ""}
      </p>
      {hits.length > 0 ? (
        <>
          <ul ref={list} id={`${id}-list`} role="listbox" aria-label={q ? "Results" : "Recent"} className="gs-list">
            {hits.map((h, i) => {
              const Icon = q ? KIND[h.kind].icon : History;
              const group = q ? (i === 0 || hits[i - 1].kind !== h.kind) && KIND[h.kind].label : i === 0 && "Recent";
              return (
                <li key={h.key} role="presentation" className="gs-item">
                  {group && <span className="gs-group" aria-hidden>{group}</span>}
                  <div className={`gs-line ${i === on ? "gs-line-on" : ""}`} onMouseMove={() => setAt(i)}>
                    {/* the keys stay in the box (aria-activedescendant): a row is pressed, never focused */}
                    <div id={`${id}-${i}`} role="option" aria-selected={i === on} className="gs-row" onClick={() => go(h)}>
                      <Icon size={16} className="gs-icon" aria-hidden />
                      <span className={`gs-title ${h.kind === "page" ? "" : "ltr"}`}>{h.title}</span>
                      {h.sub && <span className="gs-sub">{h.sub}</span>}
                      {h.to !== "page" && <span className="gs-to">{DEST_LABEL[h.to]}</span>}
                    </div>
                    {/* the line's other screens — by the mouse here, by Ctrl+Enter from the box (said
                        under the list); a listbox owns options only, so they are kept out of its tree */}
                    {h.also.map((t) => {
                      const To = DEST_ICON[t.to];
                      return (
                        <button key={t.to} type="button" tabIndex={-1} aria-hidden className="gs-act" title={`Open in ${DEST_LABEL[t.to]}`} onClick={() => go(h, t)}>
                          <To size={15} aria-hidden />
                        </button>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
          {cur && (
            <p id={`${id}-keys`} className="gs-keys">
              <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
              <span><kbd>Enter</kbd> {cur.to === "page" ? "open" : DEST_LABEL[cur.to]}</span>
              {cur.also[0] && <span><kbd>Ctrl</kbd><kbd>Enter</kbd> {DEST_LABEL[cur.also[0].to]}</span>}
            </p>
          )}
        </>
      ) : found.failed && found.q === q && asks ? (
        <EmptyState compact icon={Search} title="The search could not be read" hint="Check the connection and type again." />
      ) : q && !waiting ? (
        <EmptyState compact icon={Search} title={`Nothing found for “${q}”`} hint={asks ? "Try fewer letters, or another part of the code." : `Type at least ${SEARCH_MIN} letters to search the orders and materials.`} />
      ) : null}
    </Modal>
  );
}
