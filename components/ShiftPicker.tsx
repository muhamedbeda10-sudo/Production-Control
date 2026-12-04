"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { factoryDayISO } from "@/lib/domain/dates";
import { recordsShift, type ShiftName } from "@/lib/domain/recordingSlot";

// The shift every production record carries (spec #130): the supervisor picks
// Day or Night once, and this device keeps it for the rest of the factory day
// (a new day asks again). One store for every recording screen, so the pick on
// the Floor holds on the tracker and the machine plan too. The server refuses
// a record without one (lib/server/stageSlot.ts pickedShift).

const KEY = "recordShift";
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};

/** The shift picked on this device today, or null. */
export function currentShift(): ShiftName | null {
  try {
    const [day, shift] = (localStorage.getItem(KEY) ?? "").split("|");
    return day === factoryDayISO(new Date()) && (shift === "day" || shift === "night") ? shift : null;
  } catch {
    return null;
  }
}

function setShift(shift: ShiftName) {
  try {
    localStorage.setItem(KEY, `${factoryDayISO(new Date())}|${shift}`);
  } catch {}
  listeners.forEach((l) => l());
}

export function useShift(): ShiftName | null {
  return useSyncExternalStore(subscribe, currentShift, () => null);
}

/** Put the picked shift on a record's form; false when the stage needs one and
 *  none is picked (nothing is sent then). A delivery carries none. */
export function withShift(fd: FormData, stage?: string): boolean {
  if (stage !== undefined && !recordsShift(stage)) return true;
  const shift = currentShift();
  if (shift) fd.set("shift", shift);
  return shift !== null;
}

const CHOICES: { id: ShiftName; label: string; Icon: typeof Sun }[] = [
  { id: "day", label: "Day", Icon: Sun },
  { id: "night", label: "Night", Icon: Moon },
];

/** Day | Night — the shift the records typed here go on. Outlined while none is picked. */
export function ShiftPicker({ className = "" }: { className?: string }) {
  const shift = useShift();
  return (
    <div role="group" aria-label="Shift" className={`inline-flex items-center gap-2 ${className}`}>
      <span className={`text-xs font-semibold ${shift ? "text-muted" : "text-bad-fg"}`}>{shift ? "Shift" : "Pick the shift"}</span>
      <div className={`segmented${shift ? "" : " ring-2 ring-[var(--bad-fg)]"}`}>
        {CHOICES.map(({ id, label, Icon }) => (
          <button key={id} type="button" className="seg-icon" aria-pressed={shift === id} onClick={() => setShift(id)}>
            <Icon size={14} aria-hidden /> {label}
          </button>
        ))}
      </div>
    </div>
  );
}
