"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { CalendarPlus } from "lucide-react";
import type { PlanKind } from "@/app/tracker/planUploadActions";

// The Plan Tracker bar's "Plan orders" button: the popup (components/report/PlanUpload.tsx) loads when it is pressed,
// so the Plan Tracker's first load stays within its budget (docs/performance.md).
const PlanOrders = dynamic(() => import("./PlanUpload").then((m) => m.PlanOrders));

/** The plan's name inside a sentence. */
const PLAN_NOUN: Record<PlanKind, string> = { TX: "transformer", LV: "LV panel (USS / PSS)", MB: "meter box" };

/** `plans`: the plans this person may change on this line's Plan Tracker. */
export function PlanOrdersButton({ plans }: { plans: readonly PlanKind[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)} title={`The ${plans.map((p) => PLAN_NOUN[p]).join(" and ")} plan: upload the monthly file, or add / change one order — reviewed before Confirm`}>
        <CalendarPlus size={15} aria-hidden /> Plan orders
      </button>
      {open && <PlanOrders plans={plans} onClose={() => setOpen(false)} />}
    </>
  );
}
