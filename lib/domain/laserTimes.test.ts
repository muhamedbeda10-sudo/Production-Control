import { describe, expect, it } from "vitest";
import { fitLaser, laserUse, MIN_DAYS, type LaserDay } from "./laserTimes";

// A laser that cuts at `pct` % of its parameter speed and handles a sheet in `h` minutes, on days of different work.
function days(pct: number, h: number, n: number, noise = (_: number) => 0): LaserDay[] {
  return Array.from({ length: n }, (_, i) => {
    const cut = 150 + 37 * ((i * 7) % 11), sheets = 10 + ((i * 5) % 13) * 2, pierce = 20 + i;
    const work = cut / (pct / 100) + pierce + sheets * h + noise(i);
    return { day: `2026-12-${String(i + 1).padStart(2, "0")}`, shifts: 2, workMin: work + 30, stopMin: 30, cutMin: cut, pierceMin: pierce, sheets, rows: 20, untimed: 1, noAttendance: 0 };
  });
}

describe("how long the lasers really take (#526, ADR 0068)", () => {
  it("learns the handling per sheet with the speed setting held at Plant setup's", () => {
    const f = fitLaser(days(35, 6, 12, (i) => (i % 2 ? 15 : -15)), { speedPct: 35, handlingMin: null });
    expect(f.used).toBe(12);
    expect(f.handling!.min).toBeCloseTo(6, 0);
    expect(f.propose).toEqual({ speedPct: 35, handlingMin: 6 });
  });

  it("proposes the speed setting too only when the days pin both down", () => {
    const f = fitLaser(days(42, 5, 14), { speedPct: 35, handlingMin: null });
    expect(f.both!.speedPct).toBeCloseTo(42, 5);
    expect(f.both!.handlingMin).toBeCloseTo(5, 5);
    expect(f.propose).toEqual({ speedPct: 42, handlingMin: 5 });
  });

  it("proposes nothing on too few days, nor on days that disagree, nor what Plant setup already holds", () => {
    expect(fitLaser(days(35, 6, MIN_DAYS - 1), { speedPct: 35, handlingMin: null }).propose).toBeNull();
    const wild = fitLaser(days(35, 6, 12, (i) => (i % 2 ? 400 : -300)), { speedPct: 35, handlingMin: null });
    expect(wild.propose).toBeNull();
    expect(wild.why).toMatch(/disagree/);
    const same = fitLaser(days(35, 6, 12), { speedPct: 35, handlingMin: 6 });
    expect(same.propose).toBeNull();
    expect(same.why).toMatch(/already/);
  });

  it("says so when the setting leaves no time for handling", () => {
    const f = fitLaser(days(35, 0, 12, () => -200), { speedPct: 35, handlingMin: null });
    expect(f.propose).toBeNull();
    expect(f.why).toMatch(/whole day/);
  });

  it("leaves out a day it cannot read, and says why", () => {
    const d = days(35, 6, 12);
    d[0] = { ...d[0], untimed: 5 };
    d[1] = { ...d[1], noAttendance: 1 };
    d[2] = { ...d[2], sheets: 0 };
    const f = fitLaser(d, { speedPct: 35, handlingMin: null });
    expect(f.used).toBe(9);
    expect(f.left.map((x) => x.why)).toEqual([expect.stringMatching(/could not be timed/), expect.stringMatching(/attendance/), expect.stringMatching(/no piece/)]);
    expect(f.propose).toBeNull();
  });

  it("#628 phase 5: availability and utilisation at Plant setup's figures", () => {
    const d = days(35, 6, 4);
    const u = laserUse(d, { speedPct: 35, handlingMin: 6 })!;
    expect(u.days).toBe(4);
    expect(u.stopMin).toBe(120);
    expect(u.availability).toBeCloseTo((u.workMin - 120) / u.workMin, 6);
    expect(u.utilisation).toBeCloseTo(1, 6);
    expect(laserUse([], { speedPct: 35, handlingMin: 6 })).toBeNull();
  });
});
