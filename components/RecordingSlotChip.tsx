"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { Tooltip } from "@/components/Tooltip";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryDayISO, factoryTimeAt } from "@/lib/domain/dates";
import { formatDate } from "@/lib/domain/format";
import { END_OF_DAY, recordingRule, recordingSlot, type RecordWindow, type RecordingSlot, type SlotCalendar } from "@/lib/domain/recordingSlot";
import type { ShiftCode } from "@/lib/domain/shifts";

// Where a record typed NOW lands — the day and the shift, by the plant's
// recording windows (lib/domain/recordingSlot.ts, Admin → Settings): the
// night shift's output is typed the next morning, so until the morning
// window ends a record is still the night's of the working day before. The
// server decides at the moment of the save; this is the same rule read off
// the person's clock, so whoever records sees it before typing — and sees it
// turn when a window ends, without a refresh.

export interface RecordingCalendar {
  windows: RecordWindow[];
  /** The factory's holidays and the days each shift was worked, over the last days. */
  holidays: string[];
  shiftDays: Record<ShiftCode, string[]>;
  /** The slot as the server read it when it drew the page — what shows until the browser's clock takes over. */
  slot: RecordingSlot;
}

/** The clock in half-minutes: a figure that changes only when the chip may. */
const TICK_MS = 30_000;
const tick = () => Math.floor(Date.now() / TICK_MS);
const everyTick = (onTick: () => void) => {
  const t = setInterval(onTick, TICK_MS);
  return () => clearInterval(t);
};
const noClock = () => null;

/** "the night shift of Tue 17 Nov" — never the year: the day is today's or the last days'. */
const slotWords = (s: RecordingSlot) => `the ${s.shift === "S11" ? "night" : "day"} shift of ${formatDate(s.dayISO, new Date(`${s.dayISO}T00:00:00Z`))}`;

export function RecordingSlotChip({ windows, holidays, shiftDays, slot: drawn }: RecordingCalendar) {
  // the server's own reading while the page hydrates — the two clocks need not agree to the second
  const at = useSyncExternalStore(everyTick, tick, noClock);
  const cal: SlotCalendar = { windows, holidays: new Set(holidays), shiftDays: { S9: new Set(shiftDays.S9), S11: new Set(shiftDays.S11) } };
  const now = at === null ? null : new Date(at * TICK_MS);
  const slot = now ? recordingSlot(now, cal) : drawn;
  // when the window on the clock ends — midnight for one that runs to the end of the day — and what a record counts on from then
  const until = now ? recordingRule(now, windows).until : null;
  const midnight = until === END_OF_DAY;
  const turnsAt = now && until ? (midnight ? factoryTimeAt(addDaysISO(factoryDayISO(now), 1), "00:00") : factoryTimeAt(factoryDayISO(now), until)) : null;
  const next = turnsAt ? recordingSlot(turnsAt, cal) : null;
  const turns = next && (next.dayISO !== slot.dayISO || next.shift !== slot.shift);
  const at_ = midnight ? "midnight" : until;
  const words = `What is recorded now counts on ${slotWords(slot)}${turns ? ` — until ${at_}. From ${at_} it counts on ${slotWords(next)}.` : "."}`;
  const night = slot.shift === "S11";
  const day = formatDate(slot.dayISO, new Date(`${slot.dayISO}T00:00:00Z`));
  const Icon = night ? Moon : Sun;
  return (
    // its name says the shift and the day; the rule is the tooltip's, read as its description on focus
    <Tooltip content={words}>
      <span className={`pill ${night ? "pill-info" : "pill-muted"} no-print`} tabIndex={0} role="note" aria-label={`Recording on the ${night ? "night" : "day"} shift, ${day}`}>
        <Icon size={12} aria-hidden />
        {night ? "Night" : "Day"} · {day}
      </span>
    </Tooltip>
  );
}
