"use client";

import { useSyncExternalStore } from "react";
import { floatStore, parseStored } from "@/components/floatWindow";
import { ATTENDANCE_ICON } from "@/components/icons";
import { recordsShift } from "@/lib/domain/recordingSlot";
import { ATTENDANCE_LABEL, ATTENDANCE_TIME, SHIFT_CODES, isShiftCode, usualAttendance, type ShiftCode } from "@/lib/domain/shifts";

// The shift every production record carries (spec #130): the supervisor picks
// Day or Night, and this device keeps the pick for PICK_HOURS — less than a
// shift, so a shared tablet asks again before the next shift's records can go
// on the last one's. One store for every recording screen, so the pick on the
// Floor holds on the tracker and the machine plan too. The server refuses a
// record without one (lib/server/stageSlot.ts pickedShift).

/** How long a pick holds on the device. */
export const PICK_HOURS = 8;
const store = floatStore("recordShift");

// a pick that runs out says so on screen without a click: one check a minute
// and on coming back to the window, shared by every picker on the page
const ticking = new Set<() => void>();
const tick = () => ticking.forEach((l) => l());
let timer = 0;
function subscribe(cb: () => void) {
  const off = store.subscribe(cb);
  ticking.add(cb);
  if (ticking.size === 1) {
    timer = window.setInterval(tick, 60_000);
    window.addEventListener("focus", tick);
  }
  return () => {
    off();
    ticking.delete(cb);
    if (ticking.size === 0) {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    }
  };
}

/** The shift picked on this device within the last PICK_HOURS, as stored (S9 | S11), or null. */
export function currentShift(): ShiftCode | null {
  const { at, shift } = parseStored<{ at: number; shift: string }>(store.read());
  const age = Date.now() - Number(at);
  return age >= 0 && age < PICK_HOURS * 3_600_000 && typeof shift === "string" && isShiftCode(shift) ? shift : null;
}

export function useShift(): ShiftCode | null {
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

/** Day | Night — the shift the records typed here go on; marked while none is picked. */
export function ShiftPicker({ className = "" }: { className?: string }) {
  const shift = useShift();
  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <span className={`text-xs font-semibold ${shift ? "text-muted" : "text-warn-fg"}`}>{shift ? "Shift" : "Pick the shift"}</span>
      <div className={`att${shift ? "" : " att-unset"}`} role="group" aria-label="Shift of the records typed here">
        {SHIFT_CODES.map((s) => {
          const a = usualAttendance(s);
          const Icon = ATTENDANCE_ICON[a];
          return (
            <button key={s} type="button" data-att={a} aria-pressed={shift === s} title={`${ATTENDANCE_LABEL[a]} shift ${ATTENDANCE_TIME[a]}`} onClick={() => store.write({ at: Date.now(), shift: s })}>
              <Icon size={14} aria-hidden />{ATTENDANCE_LABEL[a]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
