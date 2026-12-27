"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button, Empty, Field, IconButton, Loading, Notice, Select, Textarea, TextInput, useToast } from "hadi-ui";
import { forgetAssistant, keepAssistant } from "@/app/assistant/actions";
import { KEPT_KINDS, KEPT_NAME, KEPT_WORD, KEPT_WORDS, type Kept, type KeptIn, type KeptKind } from "@/lib/domain/assistant/kept";
import { readKept } from "./conversation";
import "./kept.css";

// What the assistant keeps of the person (#1384), the same list in an answer, on a phone and in Setup: read, changed,
// added to and removed here, without asking the assistant.

const LOST = "This did not reach the server. Check your connection and try again.";
const NEW: KeptIn = { kind: "manner", name: "", words: "" };

export default function KeptList({ kept }: { /** Read with the page; else it is read here. */ kept?: readonly Kept[] }) {
  const [all, setAll] = useState<readonly Kept[] | null>(kept ?? null), [error, setError] = useState(""), [form, setForm] = useState<{ id: number | null; of: KeptIn } | null>(null), [busy, setBusy] = useState(false), toast = useToast();
  const load = useCallback(() => void readKept().then((r) => { if (r.ok) setAll(r.data); setError(r.ok ? "" : r.error); }), []);
  useEffect(() => { if (!kept) load(); }, [kept, load]);

  const put = async (what: () => ReturnType<typeof keepAssistant>): Promise<boolean> => {
    setBusy(true);
    const r = await what().catch(() => null);
    setBusy(false); setError(r?.ok ? "" : r?.error ?? LOST);
    if (r?.ok) setAll(r.data);
    return !!r?.ok;
  };
  const save = async () => { if (form && !busy && await put(() => keepAssistant({ id: form.id, ...form.of }))) setForm(null); };
  const remove = async (k: Kept) => {
    if (await put(() => forgetAssistant({ id: k.id }))) toast(`"${k.name}" is removed`, { undo: () => void put(() => keepAssistant({ id: null, kind: k.kind, name: k.name, words: k.words })) });
  };

  if (!all) return error ? <Notice tone="danger">{error} <Button onClick={load}>Try again</Button></Notice> : <Loading rows={3} />;
  const editor = form && <Editor of={form.of} busy={busy} onChange={(of) => setForm({ ...form, of })} onSave={() => void save()} onLeave={() => { setForm(null); setError(""); }} />;
  return (
    <div className="new-kept" dir="ltr">
      {!all.length && !form && <Empty title="Nothing is kept yet">Tell the assistant how you like to be answered, or teach it a way of working by a name.</Empty>}
      {KEPT_KINDS.map((kind) => {
        const of = all.filter((k) => k.kind === kind);
        return of.length > 0 && (
          <section key={kind}>
            <h3>{KEPT_WORD[kind]}</h3>
            <ul>{of.map((k) => form?.id === k.id ? <li key={k.id}>{editor}</li> : (
              <li key={k.id}>
                <span><b dir="auto">{k.name}</b><span dir="auto">{k.words}</span></span>
                <IconButton label={`Change "${k.name}"`} icon={<Pencil aria-hidden />} disabled={busy} onClick={() => { setError(""); setForm({ id: k.id, of: { kind: k.kind, name: k.name, words: k.words } }); }} />
                <IconButton label={`Remove "${k.name}"`} icon={<Trash2 aria-hidden />} disabled={busy} onClick={() => void remove(k)} />
              </li>
            ))}</ul>
          </section>
        );
      })}
      {form?.id === null && editor}
      {error && <Notice tone="danger">{error}</Notice>}
      {!form && <Button icon={<Plus size={16} aria-hidden />} onClick={() => setForm({ id: null, of: NEW })}>Add one</Button>}
    </div>
  );
}

function Editor({ of, busy, onChange, onSave, onLeave }: { of: KeptIn; busy: boolean; onChange: (of: KeptIn) => void; onSave: () => void; onLeave: () => void }) {
  return (
    <form className="new-kept-form" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <Field label="What it is"><Select value={of.kind} onChange={(e) => onChange({ ...of, kind: e.target.value as KeptKind })} options={KEPT_KINDS.map((k) => ({ value: k, label: KEPT_WORD[k] }))} /></Field>
      <Field label="Name"><TextInput dir="auto" maxLength={KEPT_NAME} value={of.name} onChange={(e) => onChange({ ...of, name: e.target.value })} /></Field>
      <Field label="What to keep"><Textarea dir="auto" rows={3} maxLength={KEPT_WORDS} value={of.words} onChange={(e) => onChange({ ...of, words: e.target.value })} /></Field>
      <div className="hd-row"><Button type="submit" variant="main" busy={busy} disabled={!of.name.trim() || !of.words.trim()}>Keep it</Button><Button onClick={onLeave}>Leave it</Button></div>
    </form>
  );
}
