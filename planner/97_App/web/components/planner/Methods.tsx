"use client";

import { CalendarDays, CalendarRange, FileSpreadsheet, Grid2x2, Hand, Infinity as InfinityIcon, Layers, Package, Repeat, Shapes, Sparkles, Boxes } from "lucide-react";
import type { AutoPlanMethod, BuildDays, NestMethod, PlanMethod } from "@/lib/api";
import { FieldLabel, Segmented } from "@/components/primitives";

// D079 plan methods, D080 nesting methods, D082 build days (Beda 03-12). One fixed choice each; the engine holds the
// logic (scheduler.PLAN_METHODS, nest_modes.NEST_METHODS). Hard rules for every plan method: 30 of each assembly per
// day, TN + TC of one MO on the same day, one week; the automatic methods also keep due dates and backlog first, the
// manual method (D190) only warns about late units and backlog cut after newer units.

/** the four automatic methods (the comparison plans these) */
export const PLAN_METHODS: { id: AutoPlanMethod; title: string; hint: string; icon: typeof Package }[] = [
  { id: "by_model", title: "Batch by model", hint: "One model's sets together, packed full days (default)", icon: Boxes },
  { id: "as_file", title: "As file", hint: "Each unit on its cutting due day (oven day − lead days)", icon: FileSpreadsheet },
  { id: "complete_sets", title: "Complete sets", hint: "Most complete sets as early as possible", icon: Package },
  { id: "least_scrap", title: "Least scrap", hint: "Days grouped for full sheets (fewest sheets)", icon: Layers },
];

/** D190: Beda places the units on the days himself; the engine checks it and builds it like any plan */
const PICK_METHODS: { id: PlanMethod; title: string; hint: string; icon: typeof Package }[] = [
  ...PLAN_METHODS,
  { id: "manual", title: "Manual", hint: "You place the units on the days; the engine checks the rules and compares with the four methods", icon: Hand },
];

export const NEST_METHODS: { id: NestMethod; title: string; hint: string; icon: typeof Package }[] = [
  { id: "repeat_fill", title: "Repeat + fill", hint: "Repeat kit (units per kit chosen for fewest sheets), gaps filled with same-thickness parts of nearby days; takes the mixed layout when it needs fewer sheets and not more cutting programs (default)", icon: Repeat },
  { id: "operator", title: "Operator", hint: "Repeat kit like CypNest (units per kit chosen for fewest sheets): gap 0, edge 3 mm, no pulls; takes the mixed layout when it needs fewer sheets and not more cutting programs", icon: Grid2x2 },
  { id: "hybrid", title: "Full hybrid", hint: "Everything mixed: rectangles, true-shape fill, part in hole", icon: Shapes },
  { id: "auto", title: "Auto", hint: "Repeat when it costs at most max(1 sheet, 3%) more, else mixed", icon: Sparkles },
];

/** One of a few methods: the app's switch, the picked one's line beside it. */
function MethodSwitch<T extends string>({ label, items, value, onChange }: { label: string; items: { id: T; title: string; hint: string; icon: typeof Package }[]; value: T; onChange: (v: T) => void }) {
  const on = items.find((x) => x.id === value);
  return (
    <div className="space-y-1">
      <FieldLabel>{label}</FieldLabel>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Segmented label={label} value={value} onChange={onChange} wordsOnPhone={false}
          options={items.map((p) => ({ value: p.id, label: p.title, title: `${p.title}: ${p.hint}`, icon: <p.icon size={14} aria-hidden />, word: p.title }))} />
        {/* a phone shows the icons alone: the picked one is named here */}
        {on && <span className="text-xs text-muted min-w-0"><b className="sm:hidden font-semibold text-foreground">{on.title} · </b>{on.hint}</span>}
      </div>
    </div>
  );
}

export function PlanMethodPicker({ value, onChange }: { value: PlanMethod; onChange: (v: PlanMethod) => void }) {
  return <MethodSwitch label="Plan method" items={PICK_METHODS} value={value} onChange={onChange} />;
}

export function NestMethodPicker({ value, onChange }: { value: NestMethod; onChange: (v: NestMethod) => void }) {
  return <MethodSwitch label="Nesting method" items={NEST_METHODS} value={value} onChange={onChange} />;
}

type DayMode = "week" | "first" | "all";
const DAY_MODES: { id: DayMode; title: string; hint: string; icon: typeof Package }[] = [
  { id: "week", title: "Whole week", hint: "Every day of the plan week (default)", icon: CalendarRange },
  { id: "first", title: "First days", hint: "Only the first N working days; the rest stays open demand", icon: CalendarDays },
  { id: "all", title: "Whole quantity", hint: "Every unit, also the days after the week end", icon: InfinityIcon },
];

export function buildDaysValid(v: BuildDays) {
  return v.mode !== "first" || (Number.isInteger(v.n) && v.n >= 1 && v.n <= 31);
}

/** D082 the days the plan build makes. The schedule is always made for the whole demand, so a shorter build has the
 *  same days and units; what it leaves out stays open demand. */
export function BuildDaysPicker({ value, onChange }: { value: BuildDays; onChange: (v: BuildDays) => void }) {
  const mode: DayMode = value.mode === "dates" ? "week" : value.mode;
  const n = value.mode === "first" ? value.n : 1;
  const bad = !buildDaysValid(value);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <MethodSwitch label="Days to build" items={DAY_MODES} value={mode}
        onChange={(m) => onChange(m === "first" ? { mode: "first", n } : { mode: m })} />
      {mode === "first" && (
        <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
          Days
          <input type="number" min={1} max={31} step={1} className="ctl ltr tabnum w-20" value={n} aria-invalid={bad}
            onChange={(e) => onChange({ mode: "first", n: Number(e.target.value) })} />
          {bad && <span className="text-bad-fg">1–31</span>}
        </label>
      )}
    </div>
  );
}
