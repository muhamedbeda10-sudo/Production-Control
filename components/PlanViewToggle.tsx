"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { PLAN_VIEW_ICON } from "@/components/icons";
import { FilterSelect } from "@/components/FilterControls";
import { Segmented } from "@/components/primitives";
import { useAddressFilter } from "@/components/useAddressFilter";
import { LINE_PARAM, hrefWithLine, lineParam } from "@/lib/domain/lines";

/** Monthly ↔ Weekly switch, living in the filter bar — of the Plan Tracker by default:
 *  Monthly = the order registry (one row per MO, capped at the order qty);
 *  Weekly = one weekly plan laid out day by day with cumulative progress.
 *  On the Orders Registry (`basePath` "/orders") it switches between the monthly plans' orders and the
 *  weekly plan as imported. */
export function PlanViewToggle({ value, basePath = "/tracker" }: { value: "monthly" | "weekly"; basePath?: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { rest } = useAddressFilter();

  // only the line rides along: each view has filters of its own, and its RememberLastVisit
  // reopens them as they were left (lib/domain/filterAddress.ts)
  const hrefOf = (v: "monthly" | "weekly") => {
    const base = v === "weekly" ? `${basePath}?view=weekly` : basePath;
    const line = lineParam(sp.get(LINE_PARAM));
    return line ? hrefWithLine(base, line) : base;
  };
  const go = (v: "monthly" | "weekly") => { if (v !== value) router.push(hrefOf(v)); };

  const title = (v: "monthly" | "weekly") =>
    basePath === "/tracker"
      ? v === "monthly"
        ? "Monthly plan — every order, progress capped at the order quantity"
        : "Weekly plan — one week's promises day by day, cumulative progress"
      : v === "monthly"
        ? "Monthly plans — every order of the registry"
        : "Weekly plan — one week's delivery schedule as imported, day by day";
  // the word too: on a touch screen no tooltip tells the two icons apart (audit UI-15)
  return (
    <Segmented tabs label="Plan" value={value} onChange={go} onHover={(v) => rest(v && v !== value ? hrefOf(v) : null)}
      options={(["monthly", "weekly"] as const).map((v) => {
        const Icon = PLAN_VIEW_ICON[v];
        return { value: v, label: v === "monthly" ? "Monthly plan" : "Weekly plan", title: title(v), icon: <Icon size={16} aria-hidden />, word: v === "monthly" ? "Monthly" : "Weekly" };
      })} />
  );
}

/** Which weekly plan to show — newest first, defaulting to `current`, the
 *  plan of the week today falls in. On the Plan Tracker by default;
 *  `basePath` keeps another page (the fabrication worklist) on itself with
 *  only ?plan= changed. */
export function WeekPlanPicker({ plans, value, current, basePath }: { plans: number[]; value: number | null; current: number | null; basePath?: string }) {
  const sp = useSearchParams();
  const { go, ready, restOn } = useAddressFilter();
  const hrefOf = (plan: string) => {
    const next = new URLSearchParams(sp.toString());
    next.set("plan", plan);
    if (basePath) return `${basePath}?${next.toString()}`;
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
