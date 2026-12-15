import { describe, expect, it } from "vitest";
import { mainHref } from "./navBar";

describe("mainHref", () => {
  it("opens the group's main place, else its first", () => {
    expect(mainHref([{ href: "/orders" }, { href: "/capacity", main: true }])).toBe("/capacity");
    expect(mainHref([{ href: "/tracker" }, { href: "/log" }])).toBe("/tracker");
  });
});
