"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CirclePlay, Pencil, Plus } from "lucide-react";
import { useToast, type Command, type RingItem } from "hadi-ui";
import { downloadMade, madeFiles } from "@/components/downloadXlsx";
import MyMacros from "@/components/pages/macros/MyMacros";
import { MacroBar, NewMacro } from "@/components/pages/macros/MacroSteps";
import { useCanSee } from "@/components/TabAccess";
import { saveMacro } from "@/app/macros/actions";
import { addressOf, allReady, fileOf, isPageStep, pageSays, readyMacros, stepOf, stepSays, type Macro, type MacroDays, type PageStep } from "@/lib/domain/macros";

// The macros in the round menu (#1367): the ready ones of the page on screen, the person's own, making one by going from
// page to page, and the bar that leads through one of several pages. The search has them all too.

const SIZE = 18, /** Of one's own in the ring, which holds nine: the rest stand in the search. */ IN_RING = 4;
interface Kept extends MacroDays { macros: Macro[] }
const read = async (): Promise<Kept | null> => {
  const r = await fetch("/api/macros").catch(() => null);
  return r?.ok ? (await r.json()) as Kept : null;
};
const REREAD = "macros-changed";
/** The macros were changed from elsewhere, such as the assistant: the ring reads them again. */
export const macrosChanged = () => window.dispatchEvent(new Event(REREAD));
const samePage = (a: string, b: string) => { const key = (x: string) => { const [p, q = ""] = x.split("?"), w = new URLSearchParams(q); w.sort(); return `${p}?${w}`; }; return key(a) === key(b); };
const FIRST = "Finish the new macro first: keep it, or press Cancel in its bar.";
const UNREAD = "Your macros did not come. Check the connection and try again.";

export function useMacros({ onGo, onMacros }: { onGo: (to: string | (() => void)) => void; onMacros: (all: Command[]) => void }): { items: RingItem[]; parts: ReactNode } {
  const router = useRouter(), path = usePathname(), canSee = useCanSee(), toast = useToast();
  const [kept, setKept] = useState<Kept | null>(null), [open, setOpen] = useState<"new" | "mine" | null>(null), [run, setRun] = useState<{ macro: Macro; steps: PageStep[]; at: number; days: MacroDays; /** Steps whose file was made: going back to one does not make it again. */ made: readonly number[] } | null>(null);
  const [busy, setBusy] = useState(false), [fault, setFault] = useState("");
  // the browser's Back leads to an earlier step: the bar goes with the page on screen
  const here = `${path}?${useSearchParams()}`, [wasHere, setWasHere] = useState(here);
  if (here !== wasHere) {
    setWasHere(here);
    if (run && !samePage(addressOf(run.steps[run.at]!, run.days), here)) {
      const at = run.steps.findIndex((s) => samePage(addressOf(s, run.days), here));
      if (at >= 0) setRun({ ...run, at });
    }
  }
  const again = useCallback(async () => { const k = await read(); if (k) setKept(k); return k; }, []);
  useEffect(() => {
    let on = true;
    const reread = () => void read().then((k) => { if (on && k) setKept(k); });
    reread();
    // another tab, or a program, may have changed them while this one was away
    window.addEventListener(REREAD, reread); window.addEventListener("focus", reread);
    return () => { on = false; window.removeEventListener(REREAD, reread); window.removeEventListener("focus", reread); };
  }, []);

  const take = async (s: PageStep, to: string) => {
    const file = s.file && fileOf(to);
    if (!file) return;
    toast("Making the Excel file");
    const wrong = await downloadMade(file);
    if (wrong) toast(wrong);
  };
  // typed work is asked about first; the bar comes only when the page was really left
  const goTo = (macro: Macro, steps: PageStep[], at: number, days: MacroDays, made: readonly number[] = []) => {
    const s = steps[at];
    // past the last step the bar stays a moment, so a second quick press on Done does not reach what lies under it
    if (!s) { setTimeout(() => setRun((now) => (now === run ? null : now)), 500); return; }
    onGo(() => { const to = addressOf(s, days); router.push(to); setRun(steps.length > 1 ? { macro, steps, at, days, made: [...made, at] } : null); if (!made.includes(at)) void take(s, to); });
  };
  const start = async (asked: Macro) => {
    if (open === "new") { toast(FIRST); return; }
    // the days as they are now: a page may have stood open since yesterday
    const days = await again() ?? kept;
    if (!days) { toast(UNREAD); return; }
    const macro = asked.id.startsWith("ready-") ? asked : days.macros.find((m) => m.id === asked.id);
    if (!macro) { toast(`${asked.name} was removed.`); return; }
    const steps = macro.steps.filter(isPageStep).filter((s) => canSee(s.to)), out = macro.steps.length - steps.length;
    if (out) toast(steps.length ? `${out === 1 ? "One step" : `${out} steps`} of ${macro.name} cannot be done here and ${out === 1 ? "is" : "are"} passed over.` : `No step of ${macro.name} can be done here.`);
    goTo(macro, steps, 0, days);
  };
  const begin = async (what: "new" | "mine") => {
    if (open === "new") { toast(FIRST); return; }
    if (!(await again() ?? kept)) { toast(UNREAD); return; }
    if (what === "new") madeFiles.clear();
    setRun(null); setFault(""); setOpen(what);
  };
  const keep = async (name: string, steps: PageStep[]) => {
    setBusy(true); setFault("");
    const r = await saveMacro({ macro: { id: crypto.randomUUID(), name, steps: steps.map((s) => ({ ...s, label: pageSays(s.to) })) } }).catch(() => null);
    setBusy(false);
    if (!r?.ok) { setFault(r?.error ?? "The macro was not kept. Try again."); return; }
    setKept((k) => k && { ...k, macros: r.data }); setOpen(null);
    toast(`${name} is kept: in the round menu under Macros, and in the search.`);
  };
  /** The page on screen as a step, called in the bar by all it will do; the file of a report exported while the macro is
   *  made goes with it. */
  const page = (): PageStep => {
    const at = `${location.pathname}${location.search}`, file = fileOf(at), s = stepOf(at, kept!, !!file && madeFiles.has(file));
    setFault(s ? "" : "This page cannot be a step of a macro. Take it off with the arrow.");
    return s ? { ...s, label: stepSays(s) } : { do: "open", label: "A page that cannot be added", to: "" };
  };

  const own = kept?.macros ?? [];
  const says = (m: Macro) => (m.steps.length > 1 ? `${m.steps.length} steps: ${m.steps.map((s) => s.label).join("; ")}` : stepSays(m.steps[0]!));
  const seen = (m: Macro) => m.steps.every((s) => !isPageStep(s) || canSee(s.to));
  const items: RingItem[] = [
    ...readyMacros(path).filter(seen).map((m): RingItem => ({ id: m.id, label: m.name, icon: <CirclePlay size={SIZE} />, says: says(m), run: () => void start(m) })),
    ...own.slice(0, IN_RING).map((m): RingItem => ({ id: m.id, label: m.name, icon: <CirclePlay size={SIZE} />, says: says(m), run: () => void start(m) })),
    { id: "macro-new", label: "New macro", icon: <Plus size={SIZE} />, says: "Go from page to page, add each, and give it a name", run: () => void begin("new") },
    { id: "macro-mine", label: "My macros", icon: <Pencil size={SIZE} />, says: "Rename, change or remove your own", off: own.length ? undefined : "None made yet", run: () => void begin("mine") },
  ];

  // the search is told when the list itself changes, not at each drawing of the frame
  const all = useMemo((): Command[] => {
    const one = (m: Macro, group: string): Command => ({ id: `macro|${m.id}`, label: m.name, group, words: `macro ${m.steps.map((s) => s.label).join(" ")}`, run: () => void start(m) });
    return [...own.map((m) => one(m, "My macros")), ...allReady().filter(seen).map((m) => one(m, "Macros")),
      { id: "macro|new", label: "New macro", group: "Macros", words: "make add", run: () => void begin("new") },
      ...(own.length ? [{ id: "macro|mine", label: "My macros: rename, change, remove", group: "Macros", words: "edit delete", run: () => void begin("mine") }] : [])];
  }, [kept, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onMacros(all); }, [all, onMacros]);

  const parts = <>
    {open === "new" && kept && <NewMacro page={page} busy={busy} fault={fault} onKeep={(name, steps) => void keep(name, steps)} onClose={() => setOpen(null)} />}
    {open === "mine" && kept && <MyMacros macros={own} onKept={(macros) => setKept((k) => k && { ...k, macros })} onRun={(m) => { setOpen(null); void start(m); }} onClose={() => setOpen(null)} />}
    {run && <MacroBar label={run.macro.name} steps={run.steps.map(stepSays)} at={run.at} onStep={(at) => goTo(run.macro, run.steps, at, run.days, run.made)} onClose={() => setRun(null)} />}
  </>;
  return { items, parts };
}
