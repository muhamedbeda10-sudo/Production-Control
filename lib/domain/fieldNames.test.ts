import { describe, expect, it } from "vitest";
import { readableDate } from "./fieldNames";

const now = new Date("2026-10-13T10:00:00Z");

describe("readable values", () => {
  it("writes a stored day as a day and a moment on the factory clock", () => {
    expect(readableDate("2026-10-12T00:00:00.000Z", now)).toBe("Mon 12 Oct");
    expect(readableDate("2026-10-12", now)).toBe("Mon 12 Oct");
    expect(readableDate("2026-10-12T11:05:00.000Z", now)).toBe("12 Oct 14:05");
    expect(readableDate("SF01/MO/1", now)).toBeNull();
  });
});
