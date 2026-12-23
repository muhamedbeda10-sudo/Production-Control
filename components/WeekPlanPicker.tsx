"use client";

import { useSearchParams } from "next/navigation";
import { FilterSelect } from "@/components/FilterControls";
import { useAddressFilter } from "@/components/useAddressFilter";

/** Which weekly plan to show on Orders › Weekly plan — newest first, defaulting to `current`, the
 *  plan of the week today falls in. */
export function WeekPlanPicker({ plans, value, current }: { plans: number[]; value: number | null; current: number | null }) {
  const sp = useSearchParams();
  const { go, ready, restOn } = useAddressFilter();
  const hrefOf = (plan: string) => {
    const next = new URLSearchParams(sp.toString());
    next.set("plan", plan);
    next.set("view", "week");
    return `/orders?${next.toString()}`;
  };
  const options = plans.map((p, i) => ({ value: String(p), label: `Plan ${p}${p === current ? " (this week)" : i === 0 ? " (latest)" : ""}` }));
  const shown = value === null ? "" : String(value);
  // a week is always picked: no "All", no ✕
  return (
    <FilterSelect label="Week" value={shown} required allLabel={plans.length ? options[0].label : "No weekly plans"}
      options={options} onChange={(v) => { if (v) go(hrefOf(v)); }} onOpen={() => ready(options.map((o) => hrefOf(o.value)))} onActive={restOn(hrefOf)} />
  );
}
