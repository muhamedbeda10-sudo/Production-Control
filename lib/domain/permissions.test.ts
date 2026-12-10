import { describe, expect, it } from "vitest";
import { ACCESS_PERM_KEYS, MATERIAL_ACTUAL_PERM, MATERIAL_REMOVE_PERM, accessStamp, PERMISSIONS, defaultLineOf, PERM_ALERTS, PERM_KEYS, SEALED_PERM_KEYS, linePermKey, parsePerms, serializePerms, shiftPermKey } from "./permissions";

// the keys of the screens and the editing that left the app (D210, D213: Floor pages, Daily log, worklists, the
// trackers' own editing, the daily production report) — still stored on some accounts
const RETIRED = [
  "welding.edit", "tracker.shp", "painting.edit", "tracker.delivered", "tracker.status", "tracker.components", "tracker.qty", "tracker.priority",
  "tracker.editAll", "tracker.push", "lv.punching", "lv.bending", "lv.painting", "lv.status", "lv.qty", "lv.priority", "lv.import", "reports.daily",
];

describe("the keys of removed screens", () => {
  it("are gone from the catalogue, so the Users page offers none of them", () => {
    for (const k of RETIRED) expect(PERM_KEYS.has(k), k).toBe(false);
  });
  it("are dropped harmlessly from an account that still stores them", () => {
    expect([...parsePerms(RETIRED.join(","))]).toEqual([]);
    expect([...parsePerms("lv.punching,tracker.status,cut.edit,lv.prep")]).toEqual(["cut.edit", "lv.prep"]);
    expect(serializePerms(parsePerms("tracker.qty,closeout.edit"))).toBe("closeout.edit");
    // an old merged key whose successor is gone with its screen adds nothing
    expect([...parsePerms("tracker.weld,tracker.paint,lv.tracker.punch,tracker.edit")]).toEqual([]);
  });
});

describe("the panels' own keys", () => {
  it("are registered, so the Users page offers them and parsePerms keeps them", () => {
    for (const k of ["lv.closeout", "lv.prep", "shifts.lv"]) expect(PERM_KEYS.has(k), k).toBe(true);
    expect([...parsePerms("lv.prep, shifts.lv,nonsense")]).toEqual(["lv.prep", "shifts.lv"]);
  });
  it("have no welding key, and drop one an account still stores", () => {
    expect(PERM_KEYS.has("lv.welding")).toBe(false);
    expect([...parsePerms("lv.welding,lv.tracker.weld")]).toEqual([]);
  });
  it("leave out the material sheet's import — the sheet is no longer uploaded, on either line", () => {
    expect(PERM_KEYS.has("lv.material")).toBe(false);
    expect(PERM_KEYS.has("material.edit")).toBe(false);
    expect([...parsePerms("lv.material,material.edit,material.history")]).toEqual(["material.history"]);
  });

  it("follow the line for importing, closing and the drawing mark", () => {
    expect(linePermKey("TR", "import")).toBe("plans.import");
    // the panels' and the meter boxes' plan files come in (#243) under new keys: the old lv.import stays retired
    expect(linePermKey("LV", "import")).toBe("lv.plans");
    expect(PERM_KEYS.has(linePermKey("LV", "import"))).toBe(true);
    expect(linePermKey("MB", "import")).toBe("mb.plans");
    expect(PERM_KEYS.has(linePermKey("MB", "import"))).toBe(true);
    expect(linePermKey("MB", "closeout")).toBe("mb.closeout");
    expect(PERM_KEYS.has(linePermKey("MB", "closeout"))).toBe(true);
    expect(linePermKey("MB", "prep")).toBe("mb.prep");
    expect(PERM_KEYS.has(linePermKey("MB", "prep"))).toBe(true);
    expect(linePermKey("TR", "prep")).toBe("tracker.prep");
    expect(linePermKey("LV", "prep")).toBe("lv.prep");
  });

  it("leave the shift keys as they were", () => {
    expect(shiftPermKey("ShotBlast")).toBe("shifts.shotblast");
    expect(shiftPermKey("Bending")).toBe("shifts.lv");
  });
});

describe("admins follow their ticks", () => {
  it("start ticked with every access right but no notification and no opt-in choice", () => {
    const notify = PERMISSIONS.filter((p) => p.notify).map((p) => p.key);
    const optIn = PERMISSIONS.filter((p) => p.optIn).map((p) => p.key);
    expect(notify).toEqual([]);
    expect(optIn).toEqual([]);
    expect(ACCESS_PERM_KEYS.length).toBe(PERM_KEYS.size);
    expect(SEALED_PERM_KEYS.size).toBe(0);
  });
});

describe("the assistant has no keys of its own", () => {
  it("registers no ai.* key, and drops one still stored on an account", () => {
    expect([...PERM_KEYS].filter((k) => k.startsWith("ai."))).toEqual([]);
    expect([...parsePerms("cut.edit,ai.act.tracker,ai.automations,ai.off.cut.edit,ai.suggestions")]).toEqual(["cut.edit"]);
  });
});

describe("Fabrication's key", () => {
  it("is what an account that held the old tracker column key holds", () => {
    expect([...parsePerms("tracker.cut")]).toEqual(["cut.edit"]);
    expect(serializePerms(parsePerms("tracker.cut,cut.edit,lv.prep"))).toBe("cut.edit,lv.prep");
    expect(PERM_KEYS.has("tracker.cut")).toBe(false);
  });
});

describe("the Closing page's keys", () => {
  it("are kept, and unknown keys dropped", () => {
    expect([...parsePerms("closeout.edit,lv.closeout,nope")].sort()).toEqual(["closeout.edit", "lv.closeout"]);
    expect(linePermKey("TR", "closeout")).toBe("closeout.edit");
    expect(linePermKey("LV", "closeout")).toBe("lv.closeout");
    expect(PERM_ALERTS).toEqual([]);
  });
});

describe("removing a material entry", () => {
  it("is a key of its own, apart from entering", () => {
    expect(PERM_KEYS.has(MATERIAL_REMOVE_PERM)).toBe(true);
    expect(MATERIAL_REMOVE_PERM).not.toBe(MATERIAL_ACTUAL_PERM);
    expect([...parsePerms(MATERIAL_ACTUAL_PERM)]).toEqual([MATERIAL_ACTUAL_PERM]);
    expect([...parsePerms(MATERIAL_REMOVE_PERM)]).toEqual([MATERIAL_REMOVE_PERM]);
  });
});

describe("the Users page's layout", () => {
  it("has every key once in the catalogue", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("the line a screen opens on for a person", () => {
  it("is the transformers' for admins, whatever they hold", () => {
    expect(defaultLineOf(["lv.prep"], true)).toBe("TR");
  });

  it("is the panels' for someone who works only on the panels", () => {
    expect(defaultLineOf(["lv.prep", "lv.closeout"], false)).toBe("LV");
    expect(defaultLineOf(["shifts.lv", "workers.manage"], false)).toBe("LV");
  });

  it("is the meter boxes' for someone who works only on the boxes, the panels' when both (ADR 0026)", () => {
    expect(defaultLineOf(["mb.plans", "mb.closeout"], false)).toBe("MB");
    expect(defaultLineOf(["mb.prep", "lv.closeout"], false)).toBe("LV");
    expect(defaultLineOf(["mb.plans", "closeout.edit"], false)).toBe("TR");
  });

  it("is the transformers' as soon as a transformer key is held too", () => {
    expect(defaultLineOf(["lv.prep", "tracker.prep"], false)).toBe("TR");
    expect(defaultLineOf(["lv.closeout", "closeout.edit"], false)).toBe("TR");
    expect(defaultLineOf(["lv.prep", "plans.import"], false)).toBe("TR");
  });

  it("is the transformers' for someone tied to neither line", () => {
    expect(defaultLineOf([], false)).toBe("TR");
    expect(defaultLineOf(["workers.manage"], false)).toBe("TR");
    // a stored key of a removed screen ties nobody to a line
    expect(defaultLineOf(["lv.punching"], false)).toBe("TR");
  });
});

describe("accessStamp — when an open page redraws its bar", () => {
  const base = { isAdmin: false, isOwner: false, perms: "cut.edit,lv.prep", hiddenTabs: "orders,shifts" };
  it("reads the same for the same access, whatever the order it is stored in", () => {
    expect(accessStamp(base)).toBe(accessStamp({ ...base, perms: "lv.prep,cut.edit", hiddenTabs: "shifts,orders" }));
    // an old key reads as the one it became; a removed screen's key or screen changes nothing
    expect(accessStamp({ ...base, perms: "tracker.cut,lv.prep" })).toBe(accessStamp(base));
    expect(accessStamp({ ...base, perms: "cut.edit,lv.prep,tracker.push", hiddenTabs: "orders,shifts,handover,worklist.cut" })).toBe(accessStamp(base));
  });
  it("changes with a key, a screen or the standing", () => {
    const s = accessStamp(base);
    expect(accessStamp({ ...base, perms: "cut.edit" })).not.toBe(s);
    expect(accessStamp({ ...base, hiddenTabs: "orders" })).not.toBe(s);
    expect(accessStamp({ ...base, isAdmin: true })).not.toBe(s);
  });
});
