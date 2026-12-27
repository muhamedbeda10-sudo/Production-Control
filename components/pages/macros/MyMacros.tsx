"use client";

import { useState } from "react";
import { CirclePlay, Trash2, Undo2 } from "lucide-react";
import { Button, Checkbox, Dialog, Field, IconButton, Notice, TextInput } from "hadi-ui";
import { dropMacro, saveMacro } from "@/app/macros/actions";
import { MACRO_LIMITS, fileOf, isPageStep, stepSays, type Macro } from "@/lib/domain/macros";

/** The person's own macros (#1367): another name, a step less, a report's Excel file with its step, or the macro gone.
 *  Nothing changes before Save. */
export default function MyMacros({ macros, onKept, onRun, onClose }: { macros: Macro[]; onKept: (all: Macro[]) => void; onRun: (m: Macro) => void; onClose: () => void }) {
  const [mine, setMine] = useState(macros), [gone, setGone] = useState<readonly string[]>([]), [busy, setBusy] = useState(false), [fault, setFault] = useState("");
  const put = (id: string, change: Partial<Macro>) => setMine((l) => l.map((m) => (m.id === id ? { ...m, ...change } : m)));
  const changed = mine.filter((m) => !gone.includes(m.id) && JSON.stringify(m) !== JSON.stringify(macros.find((x) => x.id === m.id)));
  const dirty = changed.length > 0 || gone.length > 0;
  const save = async () => {
    setBusy(true); setFault("");
    // one at a time: each is its own write, and what was kept before a refusal stays kept
    for (const go of [...gone.map((id) => () => dropMacro({ id })), ...changed.map((macro) => () => saveMacro({ macro }))]) {
      const r = await go().catch(() => null);
      if (!r?.ok) { setBusy(false); setFault(r?.error ?? "Not saved. Try again."); return; }
      onKept(r.data);
    }
    onClose();
  };
  return (
    <Dialog open wide title="My macros" onClose={onClose} dirty={dirty}
      actions={<><Button onClick={onClose}>Cancel</Button><Button variant="main" busy={busy} disabled={!dirty || changed.some((m) => !m.name.trim())} onClick={() => void save()}>Save</Button></>}>
      <p className="hd-note">The first four stand in the round menu, all of them in the search. A macro opens pages and takes files: it saves no record by itself.</p>
      {mine.map((m) => {
        const out = gone.includes(m.id);
        return (
          <section key={m.id} className="new-macro" data-gone={out || undefined} aria-label={m.name || "Macro"}>
            <div className="new-macro-head">
              {out ? <span className="hd-grow"><strong>{m.name}</strong> <span className="hd-muted">goes when you save</span></span>
                : <Field label="Name"><TextInput dir="auto" maxLength={MACRO_LIMITS.name} value={m.name} onChange={(e) => put(m.id, { name: e.target.value })} /></Field>}
              {!out && !dirty && <Button icon={<CirclePlay size={16} aria-hidden />} onClick={() => onRun(m)}>Run</Button>}
              <IconButton variant="quiet" icon={out ? <Undo2 size={18} aria-hidden /> : <Trash2 size={18} aria-hidden />} label={out ? `Keep ${m.name}` : `Remove ${m.name}`} onClick={() => setGone(out ? gone.filter((x) => x !== m.id) : [...gone, m.id])} />
            </div>
            {!out && <ol className="new-macro-steps">
              {m.steps.map((s, i) => (
                <li key={i}>
                  <span className="hd-grow">{isPageStep(s) ? stepSays({ ...s, file: undefined }) : s.label}</span>
                  {isPageStep(s) && fileOf(s.to) && <Checkbox label="Its Excel file" checked={!!s.file} onChange={(e) => put(m.id, { steps: m.steps.map((x, n) => (n === i ? { ...s, file: e.target.checked || undefined } as typeof s : x)) })} />}
                  {m.steps.length > 1 && <IconButton variant="quiet" icon={<Trash2 size={16} aria-hidden />} label={`Take step ${i + 1} out of ${m.name}`} onClick={() => put(m.id, { steps: m.steps.filter((_, n) => n !== i) })} />}
                </li>
              ))}
            </ol>}
          </section>
        );
      })}
      {fault && <Notice tone="danger">{fault}</Notice>}
    </Dialog>
  );
}
