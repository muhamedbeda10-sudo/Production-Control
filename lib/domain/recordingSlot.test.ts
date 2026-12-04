import { describe, expect, it } from "vitest";
import { datedSlot, recordingSlot, shiftNameOf } from "./recordingSlot";

// The factory clock is Africa/Cairo: UTC+2 in November, UTC+3 in the summer.
const cairo = (iso: string, hhmm: string, offset = "+02:00") => new Date(`${iso}T${hhmm}:00${offset}`);

describe("recordingSlot — a record counts on the day it is typed, with no shift", () => {
  it("puts a record on today, morning or evening", () => {
    expect(recordingSlot(cairo("2026-11-18", "00:30"))).toEqual({ dayISO: "2026-11-18", shift: null });
    expect(recordingSlot(cairo("2026-11-18", "08:15"))).toEqual({ dayISO: "2026-11-18", shift: null });
    expect(recordingSlot(cairo("2026-11-18", "23:50"))).toEqual({ dayISO: "2026-11-18", shift: null });
  });

  it("reads the factory's clock, whatever the server's", () => {
    // 22:30 UTC on the 17th is already 00:30 on the 18th in Cairo
    expect(recordingSlot(new Date("2026-11-17T22:30:00Z")).dayISO).toBe("2026-11-18");
    expect(recordingSlot(new Date("2026-11-17T21:30:00Z")).dayISO).toBe("2026-11-17");
  });

  it("does not step back over a Friday or a holiday", () => {
    // Saturday 21 Nov 2026, 08:00 — Saturday, not Thursday
    expect(recordingSlot(cairo("2026-11-21", "08:00"))).toEqual({ dayISO: "2026-11-21", shift: null });
  });
});

describe("datedSlot — a record that names its own day", () => {
  const now = cairo("2026-11-18", "08:15");
  it("counts on the day it names, with no shift", () => {
    expect(datedSlot("2026-11-10", now)).toEqual({ dayISO: "2026-11-10", shift: null });
  });
  it("counts on today when it names none", () => {
    expect(datedSlot("", now)).toEqual({ dayISO: "2026-11-18", shift: null });
    expect(datedSlot(null, now)).toEqual({ dayISO: "2026-11-18", shift: null });
  });
});

describe("shiftNameOf — the older rows' shift, as recorded", () => {
  it("reads day, night or neither", () => {
    expect(shiftNameOf("S9")).toBe("day");
    expect(shiftNameOf("S11")).toBe("night");
    expect(shiftNameOf(null)).toBeNull();
    expect(shiftNameOf("x")).toBeNull();
  });
});

describe("the shift a record carries", () => {
  it("is the one the person picked, stored as S9 / S11; none picked is none", async () => {
    const { recordShift } = await import("./recordingSlot");
    expect(recordShift("day")).toBe("S9");
    expect(recordShift("Night")).toBe("S11");
    expect(recordShift("S11")).toBe("S11");
    expect(recordShift("")).toBeNull();
    expect(recordShift(null)).toBeNull();
    expect(recordShift("evening")).toBeNull();
  });

  it("is asked of every production stage, never of a delivery", async () => {
    const { recordsShift } = await import("./recordingSlot");
    expect(["Cut", "Welding", "ShotBlast", "Painting", "Punching", "Pressing", "Bending"].every(recordsShift)).toBe(true);
    expect(recordsShift("Delivered")).toBe(false);
  });
});
