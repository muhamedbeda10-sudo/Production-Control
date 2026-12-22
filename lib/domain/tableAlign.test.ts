import { describe, expect, it } from "vitest";
import { cellKind, columnKind } from "./tableAlign";

describe("table alignment (Beda 15-12)", () => {
  it("reads a cell's kind", () => {
    for (const t of ["1,234", "12.5", "−3", "45%", "12 h", "3 / 8", "1,200 pcs", "0"]) expect(cellKind(t)).toBe("num");
    for (const t of ["", "—", "-", " "]) expect(cellKind(t)).toBe("blank");
    expect(cellKind("TR")).toBe("mark");
    expect(cellKind("Critical", true)).toBe("mark");
    for (const t of ["Core Frame", "SF01/MO/16503-001", "12011E18M15", "Wed 9 Dec"]) expect(cellKind(t)).toBe("text");
  });
  it("units and the pieces beside them are a figure (#1254)", () => {
    expect(["21 units + 54 pcs", "1,020 + 3", "2 units + a door"].map((t) => cellKind(t))).toEqual(["num", "num", "text"]);
  });
  it("lines a column up by its filled cells", () => {
    expect(columnKind(["num", "blank", "num"])).toBe("num");
    expect(columnKind(["mark", "mark", "blank"])).toBe("mid");
    expect(columnKind(["mark", "num"])).toBe("mid");
    expect(columnKind(["num", "text"])).toBe("text");
    expect(columnKind(["blank"])).toBe("text");
  });
});
