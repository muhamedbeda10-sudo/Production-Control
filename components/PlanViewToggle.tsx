"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { PLAN_VIEW_ICON } from "@/components/icons";
import { FilterSelect } from "@/components/FilterControls";
import { useAddressFilter } from "@/components/useAddressFilter";
import { LINE_PARAM } from "@/lib/domain/lines";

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
    const next = new URLSearchParams();
    const line = sp.get(LINE_PARAM);
    if (line) next.set(LINE_PARAM, line);
    if (v === "weekly") next.set("view", "weekly");
    const qs = next.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const go = (v: "monthly" | "weekly") => { if (v !== value) router.push(hrefOf(v)); };

  return (
    <div className="seg" role="group" aria-label="Plan">
      {(["monthly", "weekly"] as const).map((v) => {
        const Icon = PLAN_VIEW_ICON[v];
        return (
          <button
            key={v}
            type="button"
            onClick={() => go(v)}
            onPointerEnter={() => { if (v !== value) rest(hrefOf(v)); }}
            onPointerLeave={() => rest(null)}
            aria-pressed={v === value}
            className={`seg-icon ${v === value ? "on" : ""}`}
            aria-label={v === "monthly" ? "Monthly plan" : "Weekly plan"}
            title={
              basePath === "/tracker"
                ? v === "monthly"
                  ? "Monthly plan — every order, progress capped at the order quantity"
                  : "Weekly plan — one week's promises day by day, cumulative progress"
                : v === "monthly"
                  ? "Monthly plans — every order of the registry"
                  : "Weekly plan — one week's delivery schedule as imported, day by day"
            }
          >
            <Icon size={16} aria-hidden />
            {/* the word too: on a touch screen no tooltip tells the two icons apart (audit UI-15) */}
            <span className="seg-word">{v === "monthly" ? "Monthly" : "Weekly"}</span>
          </button>
        );
      })}
    </div>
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
