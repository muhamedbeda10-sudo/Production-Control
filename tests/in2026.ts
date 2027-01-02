import { vi } from "vitest";

// The day these tests stand on. A day of this year is said without its year (`formatDayShort`), so a test whose
// expected words have a day of 2026 in them would fail from the first of January on. Imported for its effect alone.
vi.useFakeTimers({ now: new Date("2026-12-28T09:00:00Z"), toFake: ["Date"] });
