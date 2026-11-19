import { describe, expect, it } from "vitest";
import { pageTone } from "./pageTone";

describe("a page's tone", () => {
  it("follows the area the page is under", () => {
    expect(pageTone("/closeout")).toBe("closeout");
    expect(pageTone("/dashboards/closeout")).toBe("closeout");
    expect(pageTone("/consumables")).toBe("material");
    expect(pageTone("/admin/users")).toBe("people");
    expect(pageTone("/admin/machines")).toBe("settings");
    expect(pageTone("/admin/ai")).toBe("ai");
    expect(pageTone("/ai/playbook")).toBe("ai");
  });
  it("is the brand's for planning and production, and for a path that only starts like an area", () => {
    expect(pageTone("/tracker")).toBe("brand");
    expect(pageTone("/worklist/cut")).toBe("brand");
    expect(pageTone("/dashboards/production")).toBe("brand");
    expect(pageTone("/closeout-something")).toBe("brand");
    expect(pageTone("/closeout?day=all")).toBe("closeout");
  });
});
