// The nightly data guard: every night the plant's records of the day are
// read against a few plain rules, and what looks wrong is listed — a
// department that produced but saved no shift day, a shift day with people
// but no output, a machine stop left open, a close-out row waiting too long for its MO or its closing, a component recorded
// past its order, a return nobody re-delivered. Pure: the inputs in, the
// findings out; reading them is lib/server/dataGuard.ts, and the assistant
// turns them into fixes and messages (lib/server/automations/dailyLoop.ts).

import { daysBetweenISO } from "./dateSlicer";

export const GUARD_LIMITS = {
  /** A close-out row without its MO this many days: waiting too long. */
  needsMoDays: 2,
  /** A close-out row ready to close this many days: waiting too long. */
  readyDays: 3,
  /** An open return this many days: nobody re-delivered. */
  returnDays: 7,
  /** Findings of one kind listed (the rest counted). */
  perKind: 30,
  /** Findings the assistant's tool hands over in full. */
  toolRows: 120,
} as const;

export type GuardKind = "noShiftDay" | "noOutput" | "openStop" | "closeoutNeedsMo" | "closeoutReady" | "overRecorded" | "oldReturn";

export const GUARD_KIND_LABEL: Record<GuardKind, string> = {
  noShiftDay: "Departments that produced today but saved no shift day",
  noOutput: "Departments with a shift day saved and no output recorded",
  openStop: "Machine stops still open from an earlier day",
  closeoutNeedsMo: "Close-out rows waiting too long for an MO",
  closeoutReady: "Close-out rows ready to close, waiting too long",
  overRecorded: "Components recorded past their order's quantity",
  oldReturn: "Returns open too long",
};

/** The screen each kind of finding belongs to — hidden from a person, its
 *  findings are left out for them. */
export const GUARD_KIND_TAB: Record<GuardKind, string | null> = {
  noShiftDay: "shifts", noOutput: "shifts", openStop: "shifts", closeoutNeedsMo: "closeout", closeoutReady: "closeout", overRecorded: "tracker", oldReturn: null,
};

export interface GuardFinding {
  kind: GuardKind;
  /** One line the assistant and the inbox read. */
  text: string;
  /** What a fix would act on — the row's id, the order, the department. */
  ref: Record<string, string | number | null>;
}

export interface GuardInput {
  todayISO: string;
  /** The departments whose output was recorded today, and whose shift day was saved. */
  producedDepts: string[];
  savedDepts: { dept: string; people: number }[];
  /** Stops still open: when they began. */
  openStops: { id: number; machine: string; dept: string; startedISO: string }[];
  closeoutNeedsMo: { id: number; dateISO: string; product: string; soi: string | null; qty: number }[];
  closeoutReady: { id: number; dateISO: string; product: string; closeoutMo: string; qty: number }[];
  /** Transformer orders: per component, what each stage recorded against the quantity owed in-house. */
  orders: { mo: string; bom: string; required: number; items: { item: string; osp: number; cut: number; weld: number; shp: number; paint: number; excluded: boolean }[] }[];
  openReturns: { id: number; dateISO: string; toDept: string; bom: string; mo: string; item: string; qty: number }[];
}

export function guardFindings(i: GuardInput): GuardFinding[] {
  const out: GuardFinding[] = [];
  const saved = new Map(i.savedDepts.map((d) => [d.dept, d.people]));
  for (const dept of i.producedDepts) {
    if (!saved.has(dept)) out.push({ kind: "noShiftDay", text: `${dept} recorded output today but its shift day is not saved — the hours and the efficiency are missing.`, ref: { dept } });
  }
  const produced = new Set(i.producedDepts);
  for (const d of i.savedDepts) {
    if (d.people > 0 && !produced.has(d.dept)) out.push({ kind: "noOutput", text: `${d.dept} saved a shift day with ${d.people} present and recorded no output — unrecorded, or a day with none?`, ref: { dept: d.dept } });
  }
  for (const s of i.openStops) {
    const days = daysBetweenISO(s.startedISO, i.todayISO);
    if (days >= 1) out.push({ kind: "openStop", text: `${s.machine} (${s.dept}) has a stop open since ${s.startedISO} (${days} day${days === 1 ? "" : "s"}) — ended and not closed?`, ref: { stopId: s.id, dept: s.dept, machine: s.machine } });
  }
  for (const r of i.closeoutNeedsMo) {
    const days = daysBetweenISO(r.dateISO, i.todayISO);
    if (days >= GUARD_LIMITS.needsMoDays) out.push({ kind: "closeoutNeedsMo", text: `Close-out row #${r.id} of ${r.dateISO} (${r.product}${r.soi ? `, SOI ${r.soi}` : ""}, ×${r.qty}) has waited ${days} days for its MO.`, ref: { closeoutId: r.id, soi: r.soi } });
  }
  for (const r of i.closeoutReady) {
    const days = daysBetweenISO(r.dateISO, i.todayISO);
    if (days >= GUARD_LIMITS.readyDays) out.push({ kind: "closeoutReady", text: `Close-out row #${r.id} of ${r.dateISO} (${r.product}, ${r.closeoutMo}, ×${r.qty}) has been ready to close for ${days} days.`, ref: { closeoutId: r.id, closeoutMo: r.closeoutMo } });
  }
  for (const o of i.orders) {
    for (const c of o.items) {
      if (c.excluded) continue;
      const owed = Math.max(0, o.required - c.osp);
      const over = (["cut", "weld", "shp", "paint"] as const).filter((stage) => c[stage] > owed);
      if (over.length > 0) out.push({ kind: "overRecorded", text: `${o.mo} ${c.item}: ${over.map((s) => `${s} ${c[s]}`).join(", ")} recorded against ${owed} owed in-house — a double entry or a wrong order?`, ref: { mo: o.mo, bom: o.bom, item: c.item } });
    }
  }
  for (const r of i.openReturns) {
    const days = daysBetweenISO(r.dateISO, i.todayISO);
    if (days >= GUARD_LIMITS.returnDays) out.push({ kind: "oldReturn", text: `A return of ${r.mo || r.bom} ${r.item} ×${r.qty} to ${r.toDept} from ${r.dateISO} is still open after ${days} days.`, ref: { returnId: r.id, dept: r.toDept, mo: r.mo, bom: r.bom, item: r.item } });
  }
  return out;
}

/** The findings as the assistant and the inbox are handed them: by kind,
 *  each kind's lines capped, the rest counted. */
export function guardReport(findings: readonly GuardFinding[]): string {
  if (findings.length === 0) return "Nothing looks wrong in today's records.";
  const parts: string[] = [];
  for (const kind of Object.keys(GUARD_KIND_LABEL) as GuardKind[]) {
    const list = findings.filter((f) => f.kind === kind);
    if (list.length === 0) continue;
    const shown = list.slice(0, GUARD_LIMITS.perKind);
    parts.push(`## ${GUARD_KIND_LABEL[kind]} (${list.length})\n${shown.map((f) => `- ${f.text}`).join("\n")}${list.length > shown.length ? `\n- … and ${list.length - shown.length} more` : ""}`);
  }
  return parts.join("\n\n");
}
