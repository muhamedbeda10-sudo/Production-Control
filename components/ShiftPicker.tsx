"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { recordsShift, type ShiftName } from "@/lib/domain/recordingSlot";

// The shift every production record carries (spec #130): the supervisor picks
// Day or Night, and this device keeps the pick for PICK_HOURS — less than a
// shift, so a shared tablet asks again before the next shift's records can go
// on the last one's. One store for every recording screen, so the pick on the
// Floor holds on the tracker and the machine plan too. The server refuses a
// record without one (lib/server/stageSlot.ts pickedShift).

const KEY = "recordShift";
/** How long a pick holds on the device. */
export const PICK_HOURS = 8;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  // a pick that runs out says so on screen without a click: checked each minute and on coming back
  const tick = window.setInterval(cb, 60_000);
  window.addEventListener("storage", cb);
  window.addEventListener("focus", cb);
  return () => {
    listeners.delete(cb);
    window.clearInterval(tick);
    window.removeEventListener("storage", cb);
    window.removeEventListener("focus", cb);
  };
};

/** The shift picked on this device within the last PICK_HOURS, or null. */
export function currentShift(): ShiftName | null {
  try {
    const [at, shift] = (localStorage.getItem(KEY) ?? "").split("|");
    const age = Date.now() - Number(at);
    return age >= 0 && age < PICK_HOURS * 3_600_000 && (shift === "day" || shift === "night") ? shift : null;
  } catch {
    return null;
  }
}

function setShift(shift: ShiftName) {
  try {
    localStorage.setItem(KEY, `${Date.now()}|${shift}`);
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
