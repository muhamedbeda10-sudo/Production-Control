import { describe, expect, it } from "vitest";
import { aiActor } from "./aiActor";
import { aiBlockKey, parsePerms } from "./permissions";

describe("the person as the assistant acts for them", () => {
  it("is the person themselves while nothing is kept off", () => {
    const u = { id: 1, perms: "cut.edit,ai.act.tracker" };
    expect(aiActor(u)).toBe(u);
  });

  it("loses the rights the owner kept the assistant off — and only those", () => {
    const u = { id: 1, perms: `cut.edit,welding.edit,closeout.boms,ai.act.tracker,${aiBlockKey("welding.edit")},${aiBlockKey("closeout.boms")}` };
    const a = parsePerms(aiActor(u).perms);
    expect(a.has("cut.edit")).toBe(true);
    expect(a.has("ai.act.tracker")).toBe(true);
    expect(a.has("welding.edit")).toBe(false);
    expect(a.has("closeout.boms")).toBe(false);
    // the person's own record is untouched
    expect(u.perms).toContain("welding.edit");
  });
});
