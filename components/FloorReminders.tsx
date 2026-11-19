"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { BellPlus, BellRing, Send, Undo2 } from "lucide-react";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { useAsk } from "@/components/DataTable";
import { IconTag } from "@/components/Badge";
import { EmptyState, Field, Note } from "@/components/primitives";
import { MoCode } from "@/components/ui";
import { onInboxHead, tellInboxChanged } from "@/components/InboxBell";
import { cancelFloorReminder, dismissFloorReminder, floorReminderOptions, loadFloorReminders, sendFloorReminder } from "@/app/worklist/reminderActions";
import { armChime, playChime } from "@/lib/chime";
import {
  REMINDER_NOTE_MAX, pickReminderOption, reminderDeptLabel, reminderKey, reminderLeft, reminderOutcome, reminderQtyError, reminderRecordLinks, reminderWhat,
  type ReminderLine, type ReminderOption, type ReminderView,
} from "@/lib/domain/floorReminder";
import { formatDateTime } from "@/lib/domain/format";
import { headChanged, type InboxHead } from "@/lib/domain/inbox";
import { pruneSeen, seenStore, unseenKeys } from "@/lib/seenStore";

// The Floor's reminders (lib/domain/floorReminder.ts), in two places:
//
// - FloorReminderTools, in a Floor page's bar: the button that sends one to a
//   department before this one — the BOM, the component, the pieces held and a
//   note — with what this department sent and how each ended; and, on a
//   department that others remind, the count of what waits on it.
// - FloorReminderAlerts, on every page: the popup that tells whoever records
//   at a department what the next one holds and they have not recorded. It
//   opens by itself for a reminder the person has not been shown yet, with the
//   alert chime; "Later" hides it until the next new one. A reminder leaves by
//   itself once its pieces are recorded.
//
// The popup asks the server nothing on a timer: a reminder comes with a
// message in the person's inbox, so the bar's own poll (the inbox's head)
// says when there is news, and only then is the list read again. What this
// page itself sends, dismisses or takes back comes back with the page's own
// redraw (the layout's list).

/** Open the popup on one department's reminders (CustomEvent<Only>). */
const SHOW = "floor-reminders:show";
type Only = { line: ReminderLine; dept: string };

const { read: readSeen, write: writeSeen } = seenStore("floor.reminders.seen");

const pieces = (n: number) => `${n} piece${n === 1 ? "" : "s"}`;

/** What a reminder is about, as a list row reads it: the pieces, then the BOM and the order. */
function ReminderFacts({ r, isNew = false }: { r: ReminderView; isNew?: boolean }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      <b className="tabnum">{r.qty} × {r.itemLabel}</b>
      <span className="ltr font-semibold">{r.bom}</span>
      {r.mo && <MoCode mo={r.mo} className="text-xs text-muted" />}
      {isNew && <IconTag kind="new" tone="warning" />}
    </span>
  );
}

// ------------------------------------------------------------- the popup

export function FloorReminderAlerts({ initial, head, auto, userId }: {
  /** The open reminders waiting on the departments this person records at. */
  initial: ReminderView[];
  /** The inbox's head when the page was drawn — news since then is read. */
  head: InboxHead;
  /** Whether the popup opens by itself. The owner holds every department's key
   *  without a tick, so is not shown every department's reminders: they open
   *  them from the department's Floor page. */
  auto: boolean;
  userId: number;
}) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  // the layout was drawn again (a save, a refresh): its list is the newer one
  const [drawn, setDrawn] = useState(initial);
  if (drawn !== initial) {
    setDrawn(initial);
    setItems(initial);
  }
  const [open, setOpen] = useState<{ how: "poll" | "click"; only: Only | null } | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const [ask, askDialog] = useAsk();
  const chimed = useRef<Set<string>>(new Set());
  // the head the list was last read for: each redraw's, then each one the poll tells
  const lastHead = useRef(head);
  const isOpen = useRef(false);
  useEffect(() => { lastHead.current = head; }, [head]);
  useEffect(() => { isOpen.current = open !== null; }, [open]);

  const refresh = useCallback(async () => {
    const r = await loadFloorReminders().catch(() => null);
    if (r?.ok) setItems(r.items);
  }, []);

  // a reminder this person has not been shown yet opens the popup, once, with the chime
  useEffect(() => {
    if (!auto) return;
    const t = window.setTimeout(() => {
      // what this person sent themselves is no news to them (someone who records at both departments)
      const unseen = unseenKeys(items.filter((r) => r.byId !== userId).map((r) => reminderKey(r.id)), readSeen(userId));
      if (unseen.length === 0) return;
      setFresh(new Set(unseen));
      setOpen((o) => o ?? { how: "poll", only: null });
      const news = unseen.filter((k) => !chimed.current.has(k));
      for (const k of unseen) chimed.current.add(k);
      if (news.length > 0) playChime("alert");
    }, 600); // after the page has painted
    return () => window.clearTimeout(t);
  }, [auto, items, userId]);

  // news: the inbox's head moved (a reminder's message came, or was read
  // because it is settled), or this page changed one
  useEffect(() => {
    armChime();
    const stopHead = onInboxHead((h) => {
      const was = lastHead.current;
      if (!headChanged(was, h)) return;
      lastHead.current = h;
      // something came — or, with the list on the screen, something on it may have been settled.
      // A message merely read while the popup is closed changes nothing here.
      if (h.latestId > was.latestId || isOpen.current) void refresh();
    });
    const onShow = (e: Event) => {
      setErr("");
      setOpen({ how: "click", only: (e as CustomEvent<Only>).detail ?? null });
      void refresh();
    };
    window.addEventListener(SHOW, onShow);
    return () => {
      stopHead();
      window.removeEventListener(SHOW, onShow);
    };
  }, [refresh]);

  const only = open?.only ?? null;
  const shown = only ? items.filter((r) => r.line === only.line && r.toDept === only.dept) : items;

  /** Hide the popup until the next reminder not shown yet — the ones on the list count as shown. */
  const later = () => {
    writeSeen(userId, pruneSeen([...readSeen(userId), ...shown.map((r) => reminderKey(r.id))], items.map((r) => reminderKey(r.id))));
    setOpen(null);
    setErr("");
  };

  const dismiss = async (r: ReminderView) => {
    const from = reminderDeptLabel(r.line, r.fromDept);
    const v = await ask({
      title: "Not ours to record",
      body: <>Dismiss {from}&apos;s reminder for <b>{reminderWhat(r)}</b>? {from} is told why.</>,
      fields: [{ name: "reason", label: "Why", type: "text", required: true, placeholder: "e.g. recorded under another BOM, not made here yet" }],
      confirmLabel: "Dismiss the reminder", icon: BellRing,
    });
    if (!v) return;
    setErr("");
    start(async () => {
      const res = await dismissFloorReminder(r.id, v.reason).catch(() => null);
      if (!res?.ok) { setErr(res?.error ?? "Could not dismiss the reminder — check the connection and try again."); return; }
      setItems((xs) => xs.filter((x) => x.id !== r.id));
      tellInboxChanged(); // its message is read: the bell's number follows
      router.refresh();
    });
  };

  // a popup that opens by itself leaves the focus where the person is typing, so it is said to a screen reader
  const said = open?.how === "poll" && shown.length > 0 ? `${shown.length} reminder${shown.length === 1 ? "" : "s"} to record opened — Tab reaches ${shown.length === 1 ? "it" : "them"}.` : "";
  const status = <p className="sr-only" role="status">{said}</p>;
  // closed — or it opened by itself and everything has been settled since: nothing to show
  if (!open || (shown.length === 0 && open.how === "poll")) return <>{status}{askDialog}</>;
  const where = only ? reminderDeptLabel(only.line, only.dept) : "";
  return (
    <>
      {status}
      <Modal
        icon={BellRing} tone="brand" width="max-w-3xl" focusField={false} quiet={open.how === "poll"} busy={pending} onClose={later}
        title={shown.length === 0 ? `No reminder waits on ${where}` : `${shown.length} reminder${shown.length === 1 ? "" : "s"} to record${where ? ` — ${where}` : ""}`}
        sub="The department after yours holds these pieces and cannot record them until you have. A reminder leaves by itself once its pieces are recorded."
      >
        {shown.length === 0 ? (
          <EmptyState compact icon={<BellRing size={22} aria-hidden />} title="Nothing to record" hint="Every reminder sent here has been recorded, dismissed or taken back." />
        ) : (
          // the list runs edge to edge: the rows carry their own padding
          <ul className="-mx-4 -mt-4 divide-y">
            {shown.map((r) => {
              const isNew = fresh.has(reminderKey(r.id));
              return (
                <li key={r.id} className={`reminder-row ${isNew ? "bg-warn-bg/40" : ""}`}>
                  <div className="flex min-w-56 flex-1 flex-col gap-0.5">
                    <ReminderFacts r={r} isNew={isNew} />
                    <span className="text-[length:var(--fs-body)] text-muted">
                      {reminderDeptLabel(r.line, r.fromDept)} holds them · {r.byName} · {formatDateTime(r.atISO)}
                      {r.recorded > 0 && <> · <b className="text-foreground tabnum">{r.recorded} of {r.qty}</b> recorded since</>}
                    </span>
                    {r.note && <span className="text-[length:var(--fs-body)] whitespace-pre-wrap" dir="auto">“{r.note}”</span>}
                  </div>
                  <span className="ms-auto flex flex-wrap items-center gap-1.5">
                    {reminderRecordLinks(r.line, r.toDept).map((l, i) => (
                      <Link key={l.href} href={l.href} onClick={later} className={`btn btn-sm ${i === 0 ? "btn-primary" : "btn-secondary"}`}>{l.label}</Link>
                    ))}
                    <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => void dismiss(r)}>Not ours…</button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <ModalActions start={err ? <Note msg={{ ok: false, text: err }} /> : undefined}>
          <button type="button" className="btn btn-secondary" disabled={pending} onClick={later}>{shown.length === 0 ? "Close" : "Later"}</button>
        </ModalActions>
      </Modal>
      {askDialog}
    </>
  );
}

// ------------------------------------------------- a Floor page's buttons

export function FloorReminderTools({ line, dept, targets, incoming, sent }: {
  line: ReminderLine;
  /** The page's department, by its ledger name. */
  dept: string;
  /** The departments this person can remind from here: the ones before this
   *  one, the nearest first — none on a line's first stage, or for someone who
   *  does not record here. */
  targets: readonly string[];
  /** The open reminders waiting on this department. */
  incoming: number;
  /** What this department sent: the ones waiting, then the ones settled in the last day. */
  sent: ReminderView[];
}) {
  const [sending, setSending] = useState(false);
  const here = reminderDeptLabel(line, dept);
  const waiting = sent.filter((r) => r.status === "open").length;
  const showIncoming = () => window.dispatchEvent(new CustomEvent<Only>(SHOW, { detail: { line, dept } }));
  const sendLabel = `Remind ${targets.length === 1 ? reminderDeptLabel(line, targets[0]) : "a department before"} — pieces stand here that it has not recorded`;
  const incomingLabel = `${incoming} reminder${incoming === 1 ? "" : "s"} to record — the next department holds pieces ${here} has not recorded`;
  return (
    <>
      {incoming > 0 && (
        <button type="button" className="chip-toggle chip-icon chip-icon-count no-print" aria-haspopup="dialog" onClick={showIncoming} title={incomingLabel} aria-label={incomingLabel}>
          <BellRing size={15} aria-hidden />
          <span className="count-badge count-badge-alert">{incoming > 99 ? "99+" : incoming}</span>
        </button>
      )}
      {targets.length > 0 && (
        <button
          type="button" className={`chip-toggle chip-icon no-print ${waiting > 0 ? "chip-icon-count" : ""}`} aria-haspopup="dialog" onClick={() => setSending(true)}
          title={sendLabel} aria-label={waiting > 0 ? `${sendLabel} (${waiting} waiting)` : sendLabel}
        >
          <BellPlus size={15} aria-hidden />
          {waiting > 0 && <span className="tabnum">{waiting}</span>}
        </button>
      )}
      {sending && <SendReminder line={line} dept={dept} targets={targets} sent={sent} onClose={() => setSending(false)} />}
    </>
  );
}

const STATUS_PILL: Record<ReminderView["status"], string> = { open: "pill-warn", recorded: "pill-ok", dismissed: "pill-bad", cancelled: "pill-muted" };

/** The popup that sends a reminder, over what the department already sent. */
function SendReminder({ line, dept, targets, sent, onClose }: { line: ReminderLine; dept: string; targets: readonly string[]; sent: ReminderView[]; onClose: () => void }) {
  const router = useRouter();
  const lv = line === "LV";
  const listId = useId();
  const saysId = useId();
  const [toDept, setToDept] = useState(targets[0]);
  // what can be reminded of, per department picked — read when the popup opens
  const [loaded, setLoaded] = useState<{ toDept: string; options: ReminderOption[] } | { toDept: string; error: string } | null>(null);
  const [pick, setPick] = useState("");
  const [item, setItem] = useState("");
  // null until chosen: an MO typed in the BOM box stands until then; "" is "any of its orders", chosen
  const [mo, setMo] = useState<string | null>(null);
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const to = reminderDeptLabel(line, toDept);
  const here = reminderDeptLabel(line, dept);

  useEffect(() => {
    let live = true;
    floorReminderOptions(line, dept, toDept)
      .then((r) => { if (live) setLoaded(r.ok ? { toDept, options: r.options ?? [] } : { toDept, error: r.error ?? "Could not read the orders." }); })
      .catch(() => { if (live) setLoaded({ toDept, error: "Could not read the orders — check the connection and open this again." }); });
    return () => { live = false; };
  }, [line, dept, toDept]);

  const ready = loaded && loaded.toDept === toDept ? loaded : null;
  const options = ready && "options" in ready ? ready.options : null;
  const typed = pick.trim();
  // the BOM typed — or one of its MOs, which then is the order named
  const picked = options ? pickReminderOption(options, pick, lv) : null;
  const chosen = picked?.option ?? null;
  const theItem = chosen ? (chosen.items.find((i) => i.item === item) ?? (chosen.items.length === 1 ? chosen.items[0] : null)) : null;
  const moPicked = lv ? (chosen?.key ?? "") : (mo ?? picked?.mo ?? "");
  const missing = theItem ? (reminderLeft(theItem, moPicked || null) ?? theItem.missing) : null;
  const n = Number(qty);
  const qtyError = theItem && qty.trim() !== "" ? reminderQtyError(n, missing, to) : null;
  const canSubmit = !!theItem && qty.trim() !== "" && !qtyError && !pending;
  const left = (m: number | null) => (m === null ? "no order quantity" : `${m} not recorded at ${to}`);

  const send = () => {
    if (!chosen || !theItem) return;
    const fd = new FormData();
    fd.set("line", line);
    fd.set("fromDept", dept);
    fd.set("toDept", toDept);
    fd.set("bom", chosen.bom);
    fd.set("mo", moPicked);
    fd.set("item", theItem.item);
    fd.set("qty", qty.trim());
    fd.set("note", note);
    setMsg(null);
    start(async () => {
      const r = await sendFloorReminder(fd).catch(() => null);
      if (!r?.ok) { setMsg({ ok: false, text: r?.error ?? "Could not send the reminder — check the connection and try again." }); return; }
      setMsg({ ok: true, text: r.sentTo ? `Sent — ${r.sentTo === 1 ? "1 person" : `${r.sentTo} people`} at ${to} ${r.sentTo === 1 ? "gets" : "get"} it in a popup.` : `Sent — it waits on ${to}'s Floor page. Nobody else is ticked to record at ${to} yet, so no popup went out.` });
      setPick(""); setItem(""); setMo(null); setQty(""); setNote("");
      router.refresh();
    });
  };

  const takeBack = (r: ReminderView) => {
    setMsg(null);
    start(async () => {
      const res = await cancelFloorReminder(r.id).catch(() => null);
      if (!res?.ok) { setMsg({ ok: false, text: res?.error ?? "Could not take the reminder back — check the connection and try again." }); return; }
      router.refresh();
    });
  };

  return (
    <Modal
      icon={BellPlus} tone="brand" width="max-w-2xl" busy={pending} onClose={onClose}
      title={`Remind ${targets.length === 1 ? to : "a department before"}`}
      sub={`Pieces stand at ${here} that the department before has not recorded, so they are on none of ${here}'s lines. Say what you hold — its people get a popup to record it.`}
    >
      <form onSubmit={(e) => { e.preventDefault(); if (canSubmit) send(); }}>
        <ModalSection title="What you hold">
          <div className="grid gap-3 sm:grid-cols-2">
            {targets.length > 1 && (
              <Field stack label="Remind" hint="The department that has not recorded the pieces — the one before this one, or one behind it">
                <select className="ctl w-full" value={toDept} onChange={(e) => { setToDept(e.target.value); setPick(""); setItem(""); setMo(null); setMsg(null); }}>
                  {targets.map((d) => <option key={d} value={d}>{reminderDeptLabel(line, d)}</option>)}
                </select>
              </Field>
            )}
            <Field stack label={lv ? "Order (MO)" : "BOM"} hint={lv ? "The panel's order — type to search the open orders" : "Type to search the open orders' BOMs — an MO finds its BOM too"}>
              <input
                className="ctl w-full ltr" list={listId} value={pick} required autoComplete="off" disabled={!options}
                placeholder={!ready ? "Reading the orders…" : lv ? "Search an MO…" : "Search a BOM…"}
                aria-invalid={typed !== "" && !!options && !chosen ? true : undefined} aria-describedby={saysId}
                onChange={(e) => { setPick(e.target.value); setItem(""); setMo(null); setMsg(null); }}
              />
              <datalist id={listId}>
                {(options ?? []).map((o) => <option key={o.key} value={o.key}>{[lv ? o.bom : "", o.description].filter(Boolean).join(" · ")}</option>)}
              </datalist>
            </Field>
            <Field stack label={lv ? "Part" : "Component"}>
              <select className="ctl w-full" value={theItem?.item ?? ""} onChange={(e) => { setItem(e.target.value); setMo(null); }} disabled={!chosen} required>
                {!theItem && <option value="">{chosen ? "Pick…" : "—"}</option>}
                {(chosen?.items ?? []).map((i) => <option key={i.item} value={i.item}>{i.label} — {left(i.missing)}</option>)}
              </select>
            </Field>
            {!lv && (
              <Field stack label="MO" hint="Leave on the BOM when the order is not known — the department records on any of its orders">
                <select className="ctl w-full ltr" value={moPicked} onChange={(e) => setMo(e.target.value)} disabled={!theItem}>
                  <option value="">{theItem ? `Any of its ${theItem.mos.length} order${theItem.mos.length === 1 ? "" : "s"}` : "—"}</option>
                  {(theItem?.mos ?? []).map((m) => <option key={m.mo} value={m.mo}>{m.mo} — {left(m.missing)}</option>)}
                </select>
              </Field>
            )}
            <Field stack label="Pieces" hint={`How many stand at ${here} that ${to} has not recorded`}>
              <input
                className="ctl w-full tabnum ltr" type="number" inputMode="numeric" step={1} min={1} max={missing ?? undefined} value={qty} required disabled={!theItem}
                aria-invalid={qtyError ? true : undefined} aria-describedby={saysId}
                onChange={(e) => { setQty(e.target.value); setMsg(null); }}
              />
            </Field>
            <Field stack label="Note" hint="Optional — anything that helps find them" className="sm:col-span-2">
              <input className="ctl w-full" value={note} maxLength={REMINDER_NOTE_MAX} dir="auto" placeholder="Optional" onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
          <div id={saysId} className="mt-2 min-h-5" aria-live="polite">
            {ready && "error" in ready && <Note msg={{ ok: false, text: ready.error }} />}
            {options && options.length === 0 && <Note msg={{ ok: false, text: `${to} has recorded every piece of every open order — there is nothing to remind it of.` }} />}
            {options && options.length > 0 && typed !== "" && !chosen && <Note msg={{ ok: false, text: lv ? `No open order “${pick.trim()}” has pieces left for ${to} to record.` : `No open order of BOM “${pick.trim()}” has pieces left for ${to} to record.` }} />}
            {qtyError && <Note msg={{ ok: false, text: qtyError }} />}
            {theItem && !qtyError && qty.trim() !== "" && (
              <p className="text-xs text-muted">{to} is asked to record <b className="text-foreground">{pieces(n)} × {theItem.label}</b> of {chosen?.bom}{moPicked ? ` on ${moPicked}` : ""}. The reminder leaves by itself once it has.</p>
            )}
          </div>
        </ModalSection>

        {sent.length > 0 && (
          <ModalSection title={`Sent from ${here}`} hint="Still waiting, and what was settled in the last day">
            <ul className="divide-y border rounded-lg">
              {sent.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[length:var(--fs-body)]">
                  <div className="flex min-w-56 flex-1 flex-col gap-0.5">
                    <ReminderFacts r={r} />
                    <span className="text-muted">
                      To {reminderDeptLabel(r.line, r.toDept)} · {r.byName} · {formatDateTime(r.atISO)}
                      {r.status === "open" && r.recorded > 0 && <> · <b className="text-foreground tabnum">{r.recorded} of {r.qty}</b> recorded since</>}
                    </span>
                  </div>
                  <span className={`pill pill-wrap ${STATUS_PILL[r.status]}`}>{reminderOutcome(r)}</span>
                  {r.status === "open" && (
                    <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => takeBack(r)} title="Take this reminder back — it leaves the other department's popup">
                      <Undo2 size={13} aria-hidden /> Take back
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </ModalSection>
        )}

        <ModalActions start={msg ? <Note msg={msg} /> : undefined}>
          <button type="button" className="btn btn-secondary" disabled={pending} onClick={onClose}>Close</button>
          <button type="submit" className="btn btn-primary" disabled={!canSubmit}><Send size={14} aria-hidden /> {pending ? "Sending…" : "Send reminder"}</button>
        </ModalActions>
      </form>
    </Modal>
  );
}
