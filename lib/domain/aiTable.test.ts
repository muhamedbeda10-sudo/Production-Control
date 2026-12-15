import { describe, expect, it } from "vitest";
import { columnKind, isFigure, withoutLeadingEmoji } from "./aiTable";

describe("figures in an answer's table", () => {
  it("reads a column's kind off its head", () => {
    expect(columnKind("MO")).toBe("id");
    expect(columnKind("BOM code")).toBe("id");
    expect(columnKind("رقم الأمر")).toBe("id");
    expect(columnKind("Badge no.")).toBe("id");
    expect(columnKind("Year")).toBe("year");
    expect(columnKind("Due date")).toBe("year");
    expect(columnKind("Week")).toBe("year");
    expect(columnKind("Pieces")).toBe("amount");
    expect(columnKind("Plan qty")).toBe("amount");
    expect(columnKind("Order qty")).toBe("amount");
    expect(columnKind("Number of pieces")).toBe("amount");
    expect(columnKind("")).toBe("unknown");
  });
});

describe("a column of figures", () => {
  it("tells a figure from a name or a date", () => {
    expect(isFigure("34")).toBe(true);
    expect(isFigure("1,234.5")).toBe(true);
    expect(isFigure("-5%")).toBe(true);
    expect(isFigure("64 pcs")).toBe(true);
    expect(isFigure("٣٤")).toBe(true);
    expect(isFigure("3 / 5")).toBe(true);
    expect(isFigure("")).toBe(false);
    expect(isFigure("—")).toBe(false);
    expect(isFigure("Cut")).toBe(false);
    expect(isFigure("MO/4471")).toBe(false);
    expect(isFigure("2026-11-02")).toBe(false);
    expect(isFigure("2026-11-02T08:00:00.000Z")).toBe(false);
    expect(isFigure("02/11/2026")).toBe(false);
    expect(isFigure("2.11.2026")).toBe(false);
  });
});

describe("sectionOf", () => {
  it("takes a leading emoji off a heading, and nothing else", () => {
    expect(withoutLeadingEmoji("📊 Figures")).toBe("Figures");
    expect(withoutLeadingEmoji("⚠️ Risks")).toBe("Risks");
    expect(withoutLeadingEmoji("1️⃣ First")).toBe("First");
    expect(withoutLeadingEmoji("1. First")).toBe("1. First");
    expect(withoutLeadingEmoji("MO 4471 ✅")).toBe("MO 4471 ✅");
  });
});
