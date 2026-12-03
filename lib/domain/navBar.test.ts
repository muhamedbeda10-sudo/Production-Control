import { describe, expect, it } from "vitest";
import { tabTap } from "./navBar";

describe("tabTap", () => {
  const links = [{ href: "/orders" }, { href: "/planner", main: true }, { href: "/cutplan" }];

  it("opens the group's main place from outside the group", () => {
    expect(tabTap(links, false)).toEqual({ go: "/planner" });
  });

  it("opens the first place when none is marked main", () => {
    expect(tabTap([{ href: "/tracker" }, { href: "/handover" }], false)).toEqual({ go: "/tracker" });
  });

  it("opens the places sheet on the lit tab", () => {
    expect(tabTap(links, true)).toEqual({ sheet: true });
  });

  it("a lit group of one place just opens it", () => {
    expect(tabTap([{ href: "/worklist/cut" }], true)).toEqual({ go: "/worklist/cut" });
  });

  it("a group with no place has no tab", () => {
    expect(tabTap([], false)).toBeNull();
  });
});
