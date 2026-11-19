"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, ExternalLink, X } from "lucide-react";
import { onInboxHead, tellInboxChanged } from "@/components/InboxBell";
import { onInboxPage, useInboxPanel } from "@/components/InboxPanel";
import { Note } from "@/components/primitives";
import { usePhone } from "@/components/floatWindow";
import { INBOX_KIND_LOOK } from "@/components/inboxLook";
import { loadInboxPopups, markInboxRead } from "@/app/inbox/actions";
import { armChime, playChime } from "@/lib/chime";
import {
  INBOX_KIND_LABEL, INBOX_POPUP_LINGER_MS, INBOX_POPUP_SHOW_MS, expirePopups, headChanged, holdPopups, mergePopups, popupsAfter, tabOfKind,
  type InboxHead, type InboxPopupCard, type InboxPopupItem,
} from "@/lib/domain/inbox";
import { formatDateTime } from "@/lib/domain/format";

// What reaches a person — an alert, a task or its news, a report or a message
// from an automation — pops up under the bell on whatever page is open, once:
// the card chimes, stays a few seconds and goes away by itself (it waits
// while the pointer or the keyboard is on it), and ✕ sends it away sooner.
// Open shows it in the inbox's window, Mark read clears it. A card that went
// away is not read: it waits under the bell, whose number says so. What was
// already waiting when the page loaded does not pop up again.
//
// It asks nothing on its own: the bar's poll (the chat's, or the bell's —
// which also asks at once when something is read anywhere) tells it the
// unread count and the newest unread item, and it fetches the cards only when
// that changes. The cards step aside — and are not fetched — while the inbox's
// window or page is open: the person is reading it there, so what comes
// meanwhile does not pop up afterwards. A phone shows the newest card alone,
// so the page stays in sight.

export function InboxAlerts({ initial }: { initial: InboxHead }) {
  const [cards, setCards] = useState<readonly InboxPopupCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inbox = useInboxPanel();
  const phone = usePhone();
  const router = useRouter();
  const pathname = usePathname();
  const hidden = onInboxPage(pathname) || !!inbox?.shown;
  // the last head the poll told, the one the cards were last fetched for
  // (null: fetch at the next chance), and the newest item that has had its
  // turn on the screen — what was waiting at page load never pops up
  const told = useRef(initial);
  const fetchedFor = useRef<InboxHead | null>(initial);
  const seenMax = useRef(initial.latestId);
  const hiddenRef = useRef(hidden);
  const seq = useRef(0);

  /** Fetch the cards if what the poll told differs from the last fetch. */
  const sync = useCallback(() => {
    const head = told.current;
    if (hiddenRef.current) {
      // read in the inbox itself: the cards go, an answer on its way is
      // dropped, and nothing of it pops up afterwards
      seq.current++;
      seenMax.current = Math.max(seenMax.current, head.latestId);
      fetchedFor.current = head;
      setCards((xs) => (xs.length > 0 ? [] : xs));
      return;
    }
    if (fetchedFor.current && !headChanged(fetchedFor.current, head)) return;
    // something was read, nothing came: no card to fetch (one read elsewhere
    // goes by itself in a few seconds)
    if (fetchedFor.current && head.latestId <= seenMax.current) {
      fetchedFor.current = head;
      return;
    }
    const n = ++seq.current;
    fetchedFor.current = head;
    loadInboxPopups()
      .catch(() => null)
      .then((r) => {
        if (n !== seq.current) return;
        if (!r?.ok) {
          // offline for a moment — the next word from the poll asks again
          fetchedFor.current = null;
          return;
        }
        const seen = seenMax.current;
        const now = Date.now();
        const fresh = popupsAfter(r.items, seen);
        setCards((xs) => mergePopups(xs, r.items, seen, now));
        // what the head named has had its turn too — an item that never pops
        // up (the person's own) is not asked about again
        seenMax.current = Math.max(seen, head.latestId, ...fresh.map((i) => i.id));
        if (fresh.length > 0) {
          // what could not be marked read was said of an earlier card
          setErr(null);
          playChime();
        }
      });
  }, []);

  useEffect(() => {
    armChime();
    return onInboxHead((head) => {
      told.current = head;
      sync();
    });
  }, [sync]);

  // shown again (and at first): catch up on what the poll told meanwhile
  useEffect(() => {
    hiddenRef.current = hidden;
    sync();
  }, [hidden, sync]);

  const expire = useCallback((at: number) => setCards((xs) => expirePopups(xs, at)), []);
  /** Let go of: every card stays a moment longer. */
  const linger = useCallback(() => setCards((xs) => holdPopups(xs, Date.now() + INBOX_POPUP_LINGER_MS)), []);

  const dismiss = (id: number) => setCards((xs) => xs.filter((x) => x.item.id !== id));

  const read = async (id: number): Promise<boolean> => {
    setErr(null);
    setBusy(true);
    const r = await markInboxRead([id]).catch(() => ({ ok: false, error: "Not marked read — check the connection and try again." }));
    setBusy(false);
    if (!r.ok) {
      setErr(r.error ?? "Not marked read.");
      // the card stays to try again
      setCards((xs) => holdPopups(xs, Date.now() + INBOX_POPUP_SHOW_MS, id));
      return false;
    }
    dismiss(id);
    // the bell asks again, and its answer brings the inbox's counts
    tellInboxChanged();
    return true;
  };

  const open = async (it: InboxPopupItem) => {
    if (!(await read(it.id))) return;
    const tab = tabOfKind(it.kind);
    if (inbox) inbox.open({ tab, taskId: it.taskId ?? undefined, itemId: it.taskId ? null : it.id });
    else router.push(it.taskId ? `/inbox?task=${it.taskId}` : `/inbox?item=${it.id}`);
  };

  if (cards.length === 0 || hidden) return null;
  // mounted only while there are cards, so what holds them starts afresh each time
  return (
    <AlertCards
      cards={phone ? cards.slice(0, 1) : cards}
      busy={busy}
      err={err}
      onOpen={(it) => void open(it)}
      onRead={(id) => void read(id)}
      onDismiss={dismiss}
      onExpire={expire}
      onLinger={linger}
    />
  );
}

/** The cards on the screen. Each goes away when its time is up — but none
 *  while the pointer or the keyboard is on them. */
function AlertCards({ cards, busy, err, onOpen, onRead, onDismiss, onExpire, onLinger }: {
  cards: readonly InboxPopupCard[];
  busy: boolean;
  err: string | null;
  onOpen: (it: InboxPopupItem) => void;
  onRead: (id: number) => void;
  onDismiss: (id: number) => void;
  onExpire: (at: number) => void;
  onLinger: () => void;
}) {
  // a mouse is over the cards: none goes away meanwhile
  const [hover, setHover] = useState(false);
  const box = useRef<HTMLElement>(null);
  // a button was pressed from the keyboard: if its card goes, the focus moves to the next
  const byKeys = useRef(false);

  // when the first card's time is up it goes — unless the keyboard is on the
  // cards right then (asked at that moment: a button removed while focused
  // never says it lost the focus), and then they all stay a moment longer
  const next = Math.min(...cards.map((c) => c.until));
  useEffect(() => {
    if (hover) return;
    const t = setTimeout(() => (box.current?.contains(document.activeElement) ? onLinger() : onExpire(next)), Math.max(0, next - Date.now()));
    return () => clearTimeout(t);
  }, [next, hover, onExpire, onLinger]);

  // a card went from under the keyboard: the focus moves to the cards left
  const ids = cards.map((c) => c.item.id).join();
  useEffect(() => {
    if (!byKeys.current) return;
    byKeys.current = false;
    if (!document.activeElement || document.activeElement === document.body) box.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  }, [ids]);

  return (
    <section
      className="inbox-alerts no-print"
      aria-label="New in your inbox"
      ref={box}
      // a mouse's hover only: a tap on a touch screen never says it left
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHover(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        setHover(false);
        onLinger();
      }}
      onClickCapture={(e) => {
        // a click with no pointer behind it is Enter or Space on a button
        if (e.detail === 0) byKeys.current = true;
      }}
    >
      <p className="sr-only" role="status">{cards.length === 1 ? "1 new item in your inbox" : `${cards.length} new items in your inbox`}</p>
      {cards.map(({ item: it }) => {
        const k = INBOX_KIND_LOOK[it.kind] ?? INBOX_KIND_LOOK.message;
        return (
          <article key={it.id} className="inbox-alert" aria-label={it.title}>
            <span className={`inbox-alert-tile ${k.tile}`} title={INBOX_KIND_LABEL[it.kind]}>
              <k.icon size={16} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <b className="inbox-alert-title" dir="auto">{it.title}</b>
                <span className="ms-auto shrink-0 text-xs text-muted tabnum whitespace-nowrap">{formatDateTime(it.createdAt)}</span>
              </div>
              {it.fromName && <div className="text-xs text-muted truncate" dir="auto">{it.fromName}</div>}
              {it.preview && <p className="inbox-alert-body line-clamp-2" dir="auto">{it.preview}</p>}
              <div className="inbox-alert-actions">
                <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => onOpen(it)}>
                  <ExternalLink size={14} aria-hidden /> Open
                </button>
                <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => onRead(it.id)}>
                  <Check size={14} aria-hidden /> Mark read
                </button>
              </div>
            </div>
            <button type="button" className="modal-close icon-btn inbox-alert-close" onClick={() => onDismiss(it.id)} title="Dismiss — it stays under the bell" aria-label={`Dismiss ${it.title} — it stays under the bell`}>
              <X size={15} aria-hidden />
            </button>
          </article>
        );
      })}
      <Note msg={err ? { ok: false, text: err } : null} className="inbox-alerts-foot" />
    </section>
  );
}
