"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { PLAN_VIEW_ICON } from "@/components/icons";
import { FilterSelect } from "@/components/FilterControls";
import { Segmented } from "@/components/primitives";
import { useAddressFilter } from "@/components/useAddressFilter";
import { LINE_PARAM, hrefWithLine, lineParam } from "@/lib/domain/lines";

/** Monthly ↔ Weekly switch, living in the filter bar — of the Plan Tracker by default:
 *  Monthly = the order registry (one row per MO, capped at the order qty);
 *  Weekly = one weekly plan laid out day by day with cumulative progress (the Orders Registry it once switched
 *  too left the app 15-12). */
export function PlanViewToggle({ value }: { value: "monthly" | "weekly" }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { rest } = useAddressFilter();

  // only the line rides along: each view has filters of its own, and its RememberLastVisit
  // reopens them as they were left (lib/domain/filterAddress.ts)
  const hrefOf = (v: "monthly" | "weekly") => {
    const base = v === "weekly" ? "/tracker?view=weekly" : "/tracker";
    const line = lineParam(sp.get(LINE_PARAM));
    return line ? hrefWithLine(base, line) : base;
  };
  const go = (v: "monthly" | "weekly") => { if (v !== value) router.push(hrefOf(v)); };

  const title = (v: "monthly" | "weekly") =>
    v === "monthly"
      ? "Monthly plan — every order, progress capped at the order quantity"
      : "Weekly plan — one week's promises day by day, cumulative progress";
  // the word too: on a touch screen no tooltip tells the two icons apart (audit UI-15)
  return (
    <Segmented tabs label="Plan" value={value} onChange={go} onHover={(v) => rest(v && v !== value ? hrefOf(v) : null)}
      options={(["monthly", "weekly"] as const).map((v) => {
        const Icon = PLAN_VIEW_ICON[v];
        return { value: v, label: v === "monthly" ? "Monthly plan" : "Weekly plan", title: title(v), icon: <Icon size={16} aria-hidden />, word: v === "monthly" ? "Monthly" : "Weekly" };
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
