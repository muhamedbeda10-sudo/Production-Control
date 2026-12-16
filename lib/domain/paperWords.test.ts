import { describe, expect, it } from "vitest";
import { paperWordsOf } from "./paperWords";

describe("paperWordsOf", () => {
  it("splits a review note into a head and one item per change, marking what it was and became", () => {
    const w = paperWordsOf("Claude review 16-12 of day 15-12 (Beda: 'راجعلي ده كدا' on Log > Attendance with angle_line_15-12.jpg): 14006E16M16 frame L-4 / S-4 moved from Tank #6/#7 (not on its map) to #140/#141; Welding USS/LV day + MB auto stud day crew 2 (day row empty on the auto stud paper); TR painting day + night 15-12 OT 9 (Beda 16-12: 'طيب م ال 9 اشتغلوا اوفرتايم').");
    expect(w.head).toBe("Claude review 16-12 of day 15-12 (Beda: 'راجعلي ده كدا' on Log > Attendance with angle_line_15-12.jpg)");
    expect(w.items).toHaveLength(3);
    expect(w.items[0].filter((p) => p.kind !== "plain").map((p) => [p.kind, p.text])).toEqual([["from", "Tank #6/#7"], ["to", "#140/#141"]]);
    expect(w.items[2].find((p) => p.kind === "quote")?.text).toBe("طيب م ال 9 اشتغلوا اوفرتايم");
    expect(w.items.map((i) => i.map((p) => p.text).join(""))[1]).toBe("Welding USS/LV day + MB auto stud day crew 2 (day row empty on the auto stud paper)");
  });
  it("leaves a plain message as it is and reads arrows", () => {
    expect(paperWordsOf("cutting day L-4 10 pcs")).toEqual({ head: null, items: [[{ text: "cutting day L-4 10 pcs", kind: "plain" }]] });
    expect(paperWordsOf("qty 10 -> 12").items[0].map((p) => p.kind)).toEqual(["plain", "from", "plain", "to"]);
    expect(paperWordsOf("Beda's note; line two").items).toHaveLength(2);
  });
});
