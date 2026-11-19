"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleDot, Ellipsis, Settings2 } from "lucide-react";
import { useAiPanel } from "@/components/AiPanel";
import { useCarryLine } from "@/components/LineContext";
import { LINE_PARAM } from "@/lib/domain/lines";
import { AiRingEditor } from "@/components/AiRingEditor";
import { CENTRE, TileFace, ringLookAttrs, ringVars, tileProps } from "@/components/AiRingFace";
import { Modal, ModalSection } from "@/components/Modal";
import { AiRingLookPicker } from "@/components/AiRingLookPicker";
import { Note } from "@/components/primitives";
import { AI_RING_LOOK_DEFS, appActionOfItem, ringAim, ringCentre, ringCount, ringItemKind, ringSpots, tileLabel, type AiRingItem, type AiRingLook, type RingSpot } from "@/lib/domain/aiRing";
import { OPEN_SEARCH_EVENT } from "@/lib/domain/globalSearch";
import { ringPageOf, type RingPage } from "@/lib/domain/ringPages";
import { toneFor } from "@/lib/domain/tones";
import { saveMyAiRing, saveMyAiRingLook } from "@/app/prefs/actions";
import { pageName, readAiTarget } from "@/lib/aiTarget";
import type { AiTarget } from "@/lib/domain/aiExplain";
import { AI_RING_FLAG, AI_RING_SKIP as SKIP, isTouchMenu } from "@/lib/touchMenu";

// The AI ring (lib/domain/aiRing): a middle click anywhere on a computer —
// or, on a phone, a long press on a spot nothing else answers (a row's menu
// and "Ask AI" keep theirs) — opens up to sixteen of the assistant's tiles in
// a disc around the pointer, each a slice of it with its icon and its name
// inside: the first eight on the ring, the rest on a
// second ring round it (where the screen has no room for both, one ring at a
// time behind its ⋯ button). A tile is picked by a click, or in one move:
// keep the wheel (the finger) down, drag towards the tile, let go. A tile opens the assistant on it, as its tile
// in the chat would (its form first, if it has one); the centre opens the
// assistant itself — or, on a phone, asks about what was pressed (the "Ask
// AI" a long press gave before the ring); Customize keeps the person's own tiles.
// A page on it is a link: it opens at once (in a new tab with Ctrl or a middle click). A middle
// click on a link still opens it in a new tab, and a field keeps its own clicks.

/** Both rings show only where they open about the pointer: this much room past them. */
const TWO_RINGS_SPARE = 100;
/** A press becomes a drag towards a tile once the pointer has gone this far (px) — more than a click's wobble. */
const FLICK_MIN = 28;
/** A drag past the ring's edge still points at the slice it left, this far out (px). */
const AIM_PAST = 40;

export function AiRing({ tiles, kept, allowed, own, look, ownLook }: {
  tiles: AiRingItem[];
  /** The ring as kept — what Customize edits. */
  kept: AiRingItem[];
  allowed: AiRingItem[];
  own: boolean;
  /** The look it wears (lib/domain/aiRing: AI_RING_LOOK_DEFS), and whether it is the person's own. */
  look: AiRingLook;
  ownLook: boolean;
}) {
  const def = AI_RING_LOOK_DEFS[look];
  const ai = useAiPanel();
  const router = useRouter();
  const canAsk = !!ai?.canAsk;
  // a page of the menus keeps the line the address names, as the bar's places
  // do; a worklist names its own, and a tool takes none
  const carry = useCarryLine();
  const pageHref = useCallback((p: RingPage) => (p.need || p.href.includes(`${LINE_PARAM}=`) ? p.href : carry(p.href)), [carry]);
  // open with the assistant, or with a page on it alone —
  // or empty, with something to put on it from its Customize
  const on = canAsk || tiles.length > 0 || allowed.length > 0;
  /** Where it is open; `paged`: two rings and no room for both — one at a time. */
  const [at, setAt] = useState<{ x: number; y: number; target: AiTarget | null; paged: boolean } | null>(null);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState(false);
  // the press that opened it, while it is still down: let go on a tile to pick it
  const hold = useRef<{ x: number; y: number; armed: boolean; touch: boolean } | null>(null);
  const aimAt = useRef<number | null>(null);
  const [aim, setAim] = useState<number | null>(null);
  const spots = useMemo(() => (at ? ringSpots(tiles, { inner: def.inner, outer: def.outer ?? def.inner, paged: at.paged, page }) : []), [at, tiles, page, def]);
  const live = useRef<{ at: { x: number; y: number } | null; spots: RingSpot[]; pick: (id: AiRingItem) => void }>({ at: null, spots: [], pick: () => {} });
  // the drag's listeners, on the page only while the press is down
  const unhook = useRef<(() => void) | null>(null);
  const drop = useCallback(() => { unhook.current?.(); unhook.current = null; hold.current = null; aimAt.current = null; setAim(null); }, []);
  const close = useCallback(() => { drop(); setAt(null); }, [drop]);
  const count = tiles.length;

  useEffect(() => {
    if (!on) return;
    const open = (x: number, y: number, touch: boolean, target: AiTarget | null = null) => {
      const view = { w: window.innerWidth, h: window.innerHeight };
      const two = ringCount(count) === 2;
      // a look with one ring at a time, or no room for both: the second behind its switch
      const paged = two && (!def.outer || Math.min(view.w, view.h) < 2 * def.reach2 + TWO_RINGS_SPARE);
      drop();
      hold.current = { x, y, armed: false, touch };
      const hooks: [keyof DocumentEventMap, EventListener, AddEventListenerOptions?][] = touch
        ? [["touchmove", onTouchMove as EventListener, { passive: false }], ["touchend", onTouchEnd as EventListener], ["touchcancel", drop]]
        : [["mousemove", onMove as EventListener], ["mouseup", onUp as EventListener]];
      for (const [type, fn, opts] of hooks) document.addEventListener(type, fn, opts);
      unhook.current = () => { for (const [type, fn] of hooks) document.removeEventListener(type, fn); };
      setPage(0);
      setAt({ ...ringCentre({ x, y }, view, two && !paged ? def.reach2 : def.reach), target, paged });
    };
    // the pointer, still down, moves: the tile it is aimed at lights
    const track = (x: number, y: number) => {
      const h = hold.current;
      const c = live.current.at;
      if (!h || !c) return;
      if (!h.armed && Math.hypot(x - h.x, y - h.y) < FLICK_MIN) return;
      h.armed = true;
      const i = ringAim(live.current.spots, x - c.x, y - c.y, AIM_PAST);
      if (i !== aimAt.current) { aimAt.current = i; setAim(i); }
    };
    // let go: the tile aimed at is picked; a plain click leaves the ring open
    const release = (): boolean => {
      const armed = !!hold.current?.armed;
      const spot = aimAt.current === null ? null : live.current.spots[aimAt.current];
      drop();
      if (!armed || !spot) return false;
      live.current.pick(spot.id);
      return true;
    };
    // long presses are the ring's on this page (components/AskAi steps aside)
    document.documentElement.dataset[AI_RING_FLAG] = "on";
    // a computer: the wheel's click — and no autoscroll in its place
    const onDown = (e: MouseEvent) => {
      if (e.button !== 1 || !(e.target instanceof Element) || e.target.closest(SKIP)) return;
      e.preventDefault();
      open(e.clientX, e.clientY, false);
    };
    function onMove(e: MouseEvent) {
      // the wheel came up somewhere this page never heard of
      if (!(e.buttons & 4)) { drop(); return; }
      track(e.clientX, e.clientY);
    }
    function onUp(e: MouseEvent) { if (e.button === 1) release(); }
    // a finger: the same — the one finger of the long press, and the page stays still under it
    function onTouchMove(e: TouchEvent) {
      if (e.cancelable) e.preventDefault();
      if (e.touches.length === 1) track(e.touches[0].clientX, e.touches[0].clientY);
    }
    function onTouchEnd(e: TouchEvent) {
      if (e.touches.length > 0) return;
      if (release() && e.cancelable) e.preventDefault();
    }
    // a phone: a long press arrives as a right-click (Android itself, an
    // iPhone through TouchLongPress); here only when nothing nearer took it
    const onMenu = (e: MouseEvent) => {
      if (e.defaultPrevented || !(e.target instanceof Element) || e.target.closest(SKIP)) return;
      if (!isTouchMenu(e)) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim()) return;
      e.preventDefault();
      navigator.vibrate?.(10);
      open(e.clientX, e.clientY, true, canAsk ? readAiTarget(e.target) : null);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("contextmenu", onMenu);
    return () => {
      delete document.documentElement.dataset[AI_RING_FLAG];
      drop();
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("contextmenu", onMenu);
    };
  }, [on, canAsk, count, drop, def]);

  const pick = (id: AiRingItem) => {
    close();
    const page = ringPageOf(id);
    if (page) router.push(pageHref(page));
    // the search that opens from anywhere: its own box, no assistant
    else if (appActionOfItem(id)) window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
    else if (canAsk) ai!.runTile(id);
  };
  // what the listeners read: the ring as it is on screen now
  useEffect(() => { live.current = { at, spots, pick }; });

  if (!on) return null;
  return (
    <>
      {at && (
        <RingMenu
          at={at} spots={spots} aim={aim} look={look} centre={!canAsk ? "close" : at.target ? "ask" : "assistant"}
          onPick={pick} onLeave={close} pageHref={pageHref}
          onCentre={() => {
            const t = at.target;
            close();
            if (!canAsk) return;
            if (t) ai!.askAbout(t, pageName());
            else ai!.open();
          }}
          more={at.paged ? { page, onSwitch: () => setPage((p) => 1 - p) } : null}
          onCustomize={() => { close(); setEditing(true); }}
          onClose={close}
        />
      )}
      {editing && <CustomizeRing tiles={kept} allowed={allowed} own={own} look={look} ownLook={ownLook} onClose={() => setEditing(false)} />}
    </>
  );
}


function RingMenu({ at, spots, aim, look, centre, more, onPick, onLeave, pageHref, onCentre, onCustomize, onClose }: {
  at: { x: number; y: number };
  /** The look it wears. */
  look: AiRingLook;
  /** The tiles on screen, each where it sits. */
  spots: RingSpot[];
  /** The tile a drag is aimed at. */
  aim: number | null;
  /** Two rings and room for one: which is on screen, and the switch to the other. */
  more: { page: number; onSwitch: () => void } | null;
  /** What the centre does: ask about what was pressed, open the assistant, or (no assistant) close the ring. */
  centre: keyof typeof CENTRE;
  onPick: (id: AiRingItem) => void;
  /** A page's link was followed: the ring closes, the link does the rest. */
  onLeave: () => void;
  /** Where a page tile goes from the page on screen. */
  pageHref: (p: RingPage) => string;
  onCentre: () => void;
  onCustomize: () => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // the tile under the pointer or the focus: the hub names it, with its key
  const [hot, setHot] = useState<AiRingItem | null>(null);
  const named = (aim === null ? null : spots[aim]) ?? spots.find((sp) => sp.id === hot) ?? null;
  const def = AI_RING_LOOK_DEFS[look];
  // the latest handlers, without re-running the effect (and moving the focus) when they change
  const pickRef = useRef(onPick);
  const closeRef = useRef(onClose);
  useEffect(() => { pickRef.current = onPick; closeRef.current = onClose; });

  // the focus goes back where it was when the ring closes
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const items = () => [...(box.current?.querySelectorAll<HTMLElement>(".ai-ring-item") ?? [])];
    (items()[0] ?? box.current?.querySelector<HTMLElement>(".ai-ring-centre"))?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); closeRef.current(); return; }
      // Space follows a page's link, as it presses the other tiles' buttons
      if (e.key === " " && document.activeElement instanceof HTMLAnchorElement && box.current?.contains(document.activeElement)) { e.preventDefault(); document.activeElement.click(); return; }
      // 1 … 8: the tile in that place (not the browser's own Ctrl / ⌘ + digit)
      const keyed = e.ctrlKey || e.metaKey || e.altKey ? undefined : spots.find((sp) => String(sp.key) === e.key);
      if (keyed) { e.preventDefault(); pickRef.current(keyed.id); return; }
      // Tab stays on the ring: round its tiles, its centre and its gear
      if (e.key === "Tab") {
        const all = [...(box.current?.querySelectorAll<HTMLElement>("button, a") ?? [])];
        if (!all.length) return;
        e.preventDefault();
        const k = all.indexOf(document.activeElement as HTMLElement);
        all[(k + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
        return;
      }
      const list = items();
      const i = list.indexOf(document.activeElement as HTMLElement);
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (step && list.length) { e.preventDefault(); list[(i + step + list.length) % list.length].focus(); }
    };
    const away = () => closeRef.current();
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", away);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("resize", away); };
  }, [spots]);

  return (
    <div className="ai-ring-layer">
      <button type="button" className="ai-ring-scrim" aria-label="Close the AI ring" tabIndex={-1} onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div ref={box} className="ai-ring" {...ringLookAttrs(look)} role="menu" aria-label="AI ring" onMouseLeave={() => setHot(null)} style={{ left: at.x, top: at.y, ...ringVars(def, spots) }}>
        {spots.length > 0 && <span className="ai-ring-plate" aria-hidden />}
        {spots.map((sp, i) => {
          const { id, key } = sp;
          const kind = ringItemKind(id);
          const page = ringPageOf(id);
          const tile = {
            role: "menuitem" as const,
            ...tileProps(sp, i, aim === i),
            // its name, whatever the look shows of it (two looks draw the icon alone)
            "aria-label": tileLabel(id),
            title: `${tileLabel(id)}${kind === "page" ? " — opens the page" : kind === "app" ? " — opens at once (Ctrl+K)" : ""}${key ? ` (${key})` : ""}`,
            // set on the way in only (the hub and the ring's edge clear it): one render a tile crossed
            onMouseEnter: () => setHot(id),
            // the ring opens with the focus on its first tile: only a keyboard's focus names one
            onFocus: (e: React.FocusEvent<HTMLElement>) => { if (e.currentTarget.matches(":focus-visible")) setHot(id); },
            onBlur: () => setHot((h) => (h === id ? null : h)),
          };
          const face = <TileFace sp={sp} look={look} />;
          // a page is a link: Ctrl or a middle click opens it in a new tab
          return page
            ? <Link key={id} href={pageHref(page)} prefetch={false} {...tile} onClick={onLeave} onAuxClick={(e) => { if (e.button === 1) onLeave(); }}>{face}</Link>
            : <button key={id} type="button" {...tile} onClick={() => onPick(id)}>{face}</button>;
        })}
        {(() => {
          const c = CENTRE[centre];
          return (
            <button type="button" role="menuitem" className={`ai-ring-centre ${named && def.readout ? toneFor(named.id) : ""}`} onClick={onCentre} onMouseEnter={() => setHot(null)} title={c.label} aria-label={c.label}>
              {named && def.readout ? (
                <>
                  {named.key && <span className="ai-ring-key" aria-hidden>{named.key}</span>}
                  <span className="ai-ring-name" aria-hidden>{tileLabel(named.id)}</span>
                </>
              ) : (
                <>
                  <c.Icon size={22} aria-hidden />
                  {def.readout && <span className="ai-ring-name" aria-hidden>{c.short}</span>}
                </>
              )}
            </button>
          );
        })()}
        {/* the small look names the tile on one strip under the ring */}
        {look === "small" && <span className="ai-ring-pill" aria-hidden>{named ? `${named.key ? `${named.key} · ` : ""}${tileLabel(named.id)}` : CENTRE[centre].label}</span>}
        <button type="button" role="menuitem" className="ai-ring-gear" onClick={onCustomize} title="Customize your ring" aria-label="Customize your ring">
          <Settings2 size={14} aria-hidden />
        </button>
        {more && (
          <button type="button" role="menuitem" className="ai-ring-gear ai-ring-more" onClick={more.onSwitch} title={more.page ? "The first ring" : "The second ring"} aria-label={more.page ? "Show the first ring" : "Show the second ring"}>
            <Ellipsis size={14} aria-hidden />
          </button>
        )}
        {spots.length === 0 && <p className="ai-ring-empty">No tile here yet — Customize to pick yours.</p>}
      </div>
    </div>
  );
}

function CustomizeRing({ tiles, allowed, own, look, ownLook, onClose }: { tiles: AiRingItem[]; allowed: AiRingItem[]; own: boolean; look: AiRingLook; ownLook: boolean; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // the look is kept as soon as it is picked: the popup stays for the tiles
  const [worn, setWorn] = useState<{ look: AiRingLook; own: boolean }>({ look, own: ownLook });
  const send = (run: () => Promise<{ ok: boolean; error?: string }>, done: () => void) =>
    start(async () => {
      setMsg(null);
      try {
        const r = await run();
        if (!r.ok) { setMsg({ ok: false, text: r.error ?? "Failed to save." }); return; }
        router.refresh();
        done();
      } catch {
        setMsg({ ok: false, text: "The request failed — refresh the page and try again." });
      }
    });
  const save = (ids: AiRingItem[] | null) => send(() => saveMyAiRing(ids), onClose);
  const wear = (next: AiRingLook | null) => send(() => saveMyAiRingLook(next), () => {
    if (next) setWorn({ look: next, own: true });
    else onClose();
  });
  return (
    <Modal title="Your AI ring" icon={CircleDot} tone="ai" sub="Up to sixteen tiles — the assistant's, the search, and the pages you open most. The first eight sit on the ring from the top clockwise, the rest on a second ring round it; a middle click (a long press on a phone) opens it on any page." onClose={onClose} busy={pending} width="max-w-lg">
      <Note msg={msg} className="mb-2" />
      <ModalSection title="Look" hint={worn.own ? "Your own — kept as you pick." : "Now: the plant's look. Pick one to keep your own."}>
        <AiRingLookPicker name="my-ring-look" value={worn.look} onPick={(l) => wear(l)} disabled={pending} />
        {worn.own && <div><button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => wear(null)}>Use the plant&apos;s look</button></div>}
      </ModalSection>
      <ModalSection title="Tiles">
        <AiRingEditor
          inModal initial={tiles} choices={allowed} pending={pending} onSave={(ids) => save(ids)}
          extra={own ? <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => save(null)}>Use the plant&apos;s ring</button> : <span className="text-[length:var(--fs-sm)] text-muted">Now: the plant&apos;s ring</span>}
        />
      </ModalSection>
    </Modal>
  );
}
