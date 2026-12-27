import { describe, expect, it } from "vitest";
import { lookOfLink } from "./lookAt";

const here = new URL("https://app.test/orders?day=2026-12-20"), of = (href: string) => lookOfLink(href, here);
describe("what a link's look is", () => {
  it("an order, with its own day or the page's", () => {
    expect(of("/trace?mo=T1/MO/1&line=LV")).toEqual({ kind: "order", id: "T1/MO/1", line: "LV", day: "2026-12-20" });
    expect(of("/trace?mo=T1/MO/1&day=2026-12-18")).toMatchObject({ line: null, day: "2026-12-18" });
  });
  it("a BoM, and a type of a line", () => {
    expect(of("/trace?bom=B1&line=TR")).toMatchObject({ kind: "bom", id: "B1" });
    expect(of("/orders?line=TR&type=TR%7C300%20kVA")).toMatchObject({ kind: "type", id: "300 kVA", line: "TR" });
  });
  it("nothing for another page or another site", () => {
    for (const href of ["/records?view=rows", "/orders?view=late", "/trace", "https://else.test/trace?mo=1"]) expect(of(href)).toBeNull();
  });
});
