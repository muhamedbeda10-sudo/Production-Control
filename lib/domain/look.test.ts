import { describe, expect, it } from "vitest";
import { lookAsk, lookHref, lookKey } from "./look";

const ask = (q: string) => lookAsk(new URLSearchParams(q));
describe("what a look is asked for by", () => {
  it("reads back what an address was made of", () => {
    const x = { kind: "type", id: "1000 kVA", line: "TR", day: "2026-12-20" } as const;
    expect(ask(lookHref(x).split("?")[1])).toEqual(x);
    expect(lookKey({ kind: "row", id: "12" })).toBe("kind=row&id=12");
  });
  it("answers nothing for what the app does not know", () => {
    for (const q of ["", "kind=order", "kind=nothing&id=1", "kind=order&id=1&line=XX", "kind=order&id=1&day=today", "kind=type&id=1000 kVA", "kind=dept&id=cut", `kind=order&id=${"9".repeat(121)}`]) expect(ask(q)).toBeNull();
  });
});
it("a department is asked by the shift the page shows, and nothing else is", () => {
  expect(ask("kind=dept&id=cut&line=TR&shift=night")).toMatchObject({ shift: "night" });
  expect(lookKey(ask("kind=dept&id=cut&line=TR&shift=night")!)).toBe("kind=dept&id=cut&line=TR&shift=night");
  for (const q of ["kind=dept&id=cut&line=TR&shift=full", "kind=order&id=1&shift=day"]) expect(ask(q)).not.toHaveProperty("shift");
});
