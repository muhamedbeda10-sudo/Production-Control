"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, DateInput, Dialog, Field, Loading, Notice, NumberInput, Progress, Select, TextInput } from "hadi-ui";
import { askUnitsAction } from "@/app/orders/actions";
import { panelsChanged } from "@/components/pages/panel/usePanelRead";
import { ASK_DEPT, askedWords, WORDS_MAX } from "@/lib/domain/deptAsks";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import type { Station } from "@/lib/domain/stationList";
import type { AskOpening, AskRow } from "@/lib/server/deptAsks";
import { AskSend, type ToSend } from "./AskSend";

const LOST = "Not saved: check your connection, refresh the page and look before asking again.";

/** Asks a department for units of an order by a day (#1345). It opens on the thing it was pressed beside; what was asked
 *  already is said, and asking again takes its place. */
export function AskForm({ line, mo, bom, month, at, onClose }: { line: ProductLine; mo: string; bom: string; month: string; /** The component and the station it was pressed beside. */ at?: { part: string; station: Station } | null; onClose: () => void }) {
  const [opening, setOpening] = useState<AskOpening | null>(null), [error, setError] = useState(""), [sent, setSent] = useState<ToSend | null>(null), router = useRouter();
  useEffect(() => {
    const stop = new AbortController();
    void (async () => {
      try {
        const r = await fetch(`/api/asks?${new URLSearchParams({ line, mo, month })}`, { signal: stop.signal }), said = (await r.json().catch(() => null)) as (AskOpening & { error?: string }) | null;
        if (r.ok && said) setOpening(said); else setError(said?.error ?? "This did not open. Try again.");
      } catch { if (!stop.signal.aborted) setError("The server did not answer. Look at the connection, then try again."); }
    })();
    return () => stop.abort();
  }, [line, mo, month]);
  if (sent) return <AskSend saved of={sent} onClose={onClose} />;
  if (opening?.choices.length) return <Fields line={line} o={opening} at={at ?? null} onClose={onClose} onSent={(x) => { setSent(x); panelsChanged(); router.refresh(); }} />;
  return <Dialog open onClose={onClose} title={`Ask for ${bom || mo}`} actions={<Button onClick={onClose}>Close</Button>}>
    {error ? <Notice tone="danger">{error}</Notice> : opening ? <Notice tone="info">Nothing of this order is left to ask for: every station has finished it.</Notice> : <Loading rows={4} />}
  </Dialog>;
}

function Fields({ line, o, at, onClose, onSent }: { line: ProductLine; o: AskOpening; at: { part: string; station: Station } | null; onClose: () => void; onSent: (x: ToSend) => void }) {
  const [first] = useState(() => o.choices.find((c) => c.part === at?.part && c.station === at.station) ?? o.choices.find((c) => c.part === at?.part) ?? o.choices[0]);
  const [part, setPart] = useState(first.part), [station, setStation] = useState<Station>(first.station);
  const [typedQty, setQty] = useState<number | null | undefined>(undefined), [due, setDue] = useState(o.next), [words, setWords] = useState(""), [error, setError] = useState(""), [saving, start] = useTransition();
  const parts = [...new Map(o.choices.map((c) => [c.part, c.name]))], stations = o.choices.filter((c) => c.part === part), c = stations.find((x) => x.station === station) ?? stations[0], left = c.need - c.done;
  const same: AskRow | null = o.waiting.find((r) => r.partKey === c.part && r.station === c.station) ?? null;
  // until a quantity is typed: what the same request is still short of, else all that is left
  const qty = typedQty === undefined ? Math.min(left, same?.short || left) : typedQty;
  const save = () => {
    if (qty && qty > left) return;
    if (!qty) { setError("Type how many are needed."); return; }
    start(async () => {
      setError("");
      const r = await askUnitsAction({ line, mo: o.mo, month: o.month, part: c.part, station: c.station, qty, words, due, again: same?.id ?? null }).catch(() => ({ ok: false as const, error: LOST }));
      if (!r.ok) { setError(r.error); return; }
      onSent({ message: r.data.message, to: ASK_DEPT[c.station], what: askedWords({ qty, part: c.name, words }), qty, mo: o.mo, bom: o.bom, due, day: o.today, papersTo: o.papersTo, done: c.done, need: c.need });
    });
  };
  return (
    <Dialog open onClose={onClose} dirty={typedQty !== undefined || !!words.trim() || due !== o.next} title={`Ask for ${o.bom || o.mo}`}
      actions={<><Button disabled={saving} onClick={onClose}>Cancel</Button><Button variant="main" busy={saving} onClick={save}>{same ? "Ask again" : "Ask for it"}</Button></>}>
      <form className="ask-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {o.bom && <p className="hd-muted ask-order" data-whole="">Order {o.mo}</p>}
        {at && !o.choices.some((x) => x.part === at.part && x.station === at.station) && <div data-whole=""><Notice tone="info">{ASK_DEPT[at.station]} has nothing left of what you pressed. Pick what else is needed of this order.</Notice></div>}
        {same && <div data-whole=""><Notice tone={same.state === "missed" ? "danger" : "info"}>Asked already: {same.what}, {same.says.charAt(0).toLowerCase() + same.says.slice(1)}. {same.came ? `${formatFigure(same.came)} came since. ` : ""}Asking again takes its place.</Notice></div>}
        <Field label="Component"><Select value={c.part} disabled={saving} onChange={(e) => { setPart(e.target.value); setQty(undefined); }} options={parts.map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Department"><Select value={c.station} disabled={saving} onChange={(e) => { setStation(e.target.value as Station); setQty(undefined); }} options={stations.map((x) => ({ value: x.station, label: ASK_DEPT[x.station] }))} /></Field>
        <Field label="How many" hint={`${formatFigure(left)} left`} error={qty && qty > left ? `Only ${formatFigure(left)} are left` : undefined}><NumberInput key={`${c.part}|${c.station}`} min={1} max={left} value={qty} disabled={saving} onChange={setQty} /></Field>
        <Field label="By the end of"><DateInput label="By the end of" value={due} onChange={(v) => setDue(v ?? o.next)} /></Field>
        <div data-whole=""><Progress value={c.done} of={c.need} label={`${c.name}, ${ASK_DEPT[c.station].toLowerCase()}`} words={`${formatFigure(c.done)} of ${formatFigure(c.need)} now${qty && qty <= left ? `, ${formatFigure(c.done + qty)} closes it` : ""}`} /></div>
        <div data-whole=""><Field label="A word with it" optional><TextInput dir="auto" maxLength={WORDS_MAX} value={words} disabled={saving} onChange={(e) => setWords(e.target.value)} /></Field></div>
        {due < o.today && <div data-whole=""><Notice tone="danger">{formatDayShort(due)} is over: pick today or a day after it.</Notice></div>}
        {error && <div data-whole=""><Notice tone="danger">{error}</Notice></div>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
