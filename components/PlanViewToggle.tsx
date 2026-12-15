"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { PLAN_VIEW_ICON } from "@/components/icons";
import { FilterSelect } from "@/components/FilterControls";
import { Segmented } from "@/components/primitives";
import { useAddressFilter } from "@/components/useAddressFilter";
import { LINE_PARAM, hasWeeklyPlan, hrefWithLine, lineParam } from "@/lib/domain/lines";

export type TrackerFace = "summary" | "detail" | "weekly";

/** The Plan Tracker's ONE row of tabs (Beda 15-12, #862): Summary (one row per order, ten columns: the first look),
 *  Detailed (every component's stages, the grid) and, for the transformers, Weekly (one weekly plan day by day).
 *  Summary and Detailed are faces of the monthly plan, kept in the address (?face=detail) with its filters; Weekly
 *  is a view of its own (?view=weekly). `onFace`: switch between the monthly faces in place (their filters stay). */
export function PlanViewToggle({ value, onFace }: { value: TrackerFace; onFace?: (f: "summary" | "detail") => void }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { rest } = useAddressFilter();
  const line = lineParam(sp.get(LINE_PARAM));

  // only the line rides along to another view: each view has filters of its own, and its RememberLastVisit
  // reopens them as they were left (lib/domain/filterAddress.ts)
  const hrefOf = (v: TrackerFace) => {
    const base = v === "weekly" ? "/tracker?view=weekly" : v === "detail" ? "/tracker?face=detail" : "/tracker";
    return line ? hrefWithLine(base, line) : base;
  };
  const go = (v: TrackerFace) => {
    if (v === value) return;
    if (v !== "weekly" && onFace) onFace(v);
    else router.push(hrefOf(v));
  };
  const faces: TrackerFace[] = hasWeeklyPlan(line ?? "TR") ? ["summary", "detail", "weekly"] : ["summary", "detail"];
  const WORD: Record<TrackerFace, { word: string; title: string }> = {
    summary: { word: "Summary", title: "One row per order: required, made, left, progress, status, where it waits and its due day" },
    detail: { word: "Detailed", title: "Every component's stages, order by order (the grid)" },
    weekly: { word: "Weekly", title: "One week's promises day by day, cumulative progress" },
  };
  return (
    <Segmented tabs label="Plan Tracker view" value={value} onChange={go} onHover={(v) => rest(v && v !== value && (v === "weekly" || !onFace) ? hrefOf(v) : null)}
      options={faces.map((v) => {
        const Icon = PLAN_VIEW_ICON[v];
        return { value: v, label: WORD[v].word, title: WORD[v].title, icon: <Icon size={16} aria-hidden />, word: WORD[v].word };
      })} />
  );
}

/** Which weekly plan to show on the Plan Tracker's Weekly view — newest first, defaulting to `current`, the
 *  plan of the week today falls in. */
export function WeekPlanPicker({ plans, value, current }: { plans: number[]; value: number | null; current: number | null }) {
  const sp = useSearchParams();
  const { go, ready, restOn } = useAddressFilter();
  const hrefOf = (plan: string) => {
    const next = new URLSearchParams(sp.toString());
    next.set("plan", plan);
    next.set("view", "weekly");
    return `/tracker?${next.toString()}`;
  };
  const options = plans.map((p, i) => ({ value: String(p), label: `Plan ${p}${p === current ? " (this week)" : i === 0 ? " (latest)" : ""}` }));
  const shown = value === null ? "" : String(value);
  // a week is always picked: no "All", no ✕
  return (
    <FilterSelect label="Week" value={shown} required allLabel={plans.length ? options[0].label : "No weekly plans"}
      options={options} onChange={(v) => { if (v) go(hrefOf(v)); }} onOpen={() => ready(options.map((o) => hrefOf(o.value)))} onActive={restOn(hrefOf)} />
  );
}
