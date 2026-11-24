import { describe, expect, it } from "vitest";
import { ACCESS_PERM_KEYS, MATERIAL_ACTUAL_PERM, MATERIAL_REMOVE_PERM, accessStamp, PERMISSIONS, defaultLineOf, PERM_ALERTS, PERM_KEYS, SEALED_PERM_KEYS, deptPermKey, ledgerPermKey, linePermKey, parsePerms, serializePerms, shiftPermKey, trackerPermKey } from "./permissions";
import { DELIVERED_STAGE, DEPTS, ITEMS } from "./constants";
import { LV_CHAIN, LV_PRODUCTS } from "./lv";

describe("the panels' own keys", () => {
  it("are all registered, so the Users page offers them and parsePerms keeps them", () => {
    // the panels' Delivered key is gone: no screen records it — its Daily log rows are an admin's
    expect(PERM_KEYS.has("lv.tracker.delivered")).toBe(false);
    for (const k of ["lv.punching", "lv.bending", "lv.painting", "lv.status", "lv.import", "shifts.lv"]) {
      expect(PERM_KEYS.has(k), k).toBe(true);
    }
    expect([...parsePerms("lv.punching, lv.status,nonsense")]).toEqual(["lv.punching", "lv.status"]);
  });
  it("have no welding key — the panels are no longer welded — and drop one an account still stores", () => {
    expect(PERM_KEYS.has("lv.welding")).toBe(false);
    expect(PERMISSIONS.some((p) => p.key === "lv.welding")).toBe(false);
    expect([...parsePerms("lv.welding,lv.tracker.weld")]).toEqual([]);
    expect([...parsePerms("lv.bending,lv.welding,lv.tracker.weld,lv.painting")]).toEqual(["lv.bending", "lv.painting"]);
    expect(serializePerms(parsePerms("lv.welding,welding.edit"))).toBe("welding.edit");
  });
  it("leave out the material sheet's import — the sheet is no longer uploaded, on either line", () => {
    expect(PERM_KEYS.has("lv.material")).toBe(false);
    expect(PERM_KEYS.has("material.edit")).toBe(false);
    expect([...parsePerms("lv.material,material.edit,material.history")]).toEqual(["material.history"]);
  });

  it("open punching and bending — the panels' stages — and nothing on the transformers", () => {
    expect(deptPermKey("Punching")).toBe("lv.punching");
    expect(deptPermKey("Bending")).toBe("lv.bending");
    expect(deptPermKey("Cut")).toBe("cut.edit");
    expect(deptPermKey("Welding")).toBe("welding.edit");
  });

  it("govern a panel's ledger row (item PNL) at every stage, whatever its department", () => {
    // "PNL" written out, not LV_ITEM: it is what the panels' rows already in
    // the ledger carry, so this fails if the constant ever drifts from them
    expect(ledgerPermKey("Punching", "PNL")).toBe("lv.punching");
    expect(ledgerPermKey("Bending", "PNL")).toBe("lv.bending");
    expect(ledgerPermKey("Painting", "PNL")).toBe("lv.painting");
    // the panels' Delivered row is an admin's alone: a key outside the catalog (lib/server/auth.ts — hasPerm)
    expect(ledgerPermKey("Delivered", "PNL")).toBe("lv.delivered.admin");
    expect(PERM_KEYS.has(ledgerPermKey("Delivered", "PNL"))).toBe(false);
    // every making stage a key the Users page can tick
    for (const d of LV_CHAIN.filter((x) => x !== "Delivered")) expect(PERM_KEYS.has(ledgerPermKey(d, "PNL")), d).toBe(true);
  });

  it("govern a meter box part's row with the same LV keys as the panel's", () => {
    expect(ledgerPermKey("Punching", "MB-BOX")).toBe("lv.punching");
    // the press is punching's second step — under punching's key, never one of its own
    expect(ledgerPermKey("Pressing", "MB-BOX")).toBe("lv.punching");
    expect(ledgerPermKey("Pressing", "MB-BTM")).toBe("lv.punching");
    expect(ledgerPermKey("Bending", "MB-DOOR")).toBe("lv.bending");
    expect(ledgerPermKey("Painting", "MB-INS")).toBe("lv.painting");
    // the transformers' monobloc box keeps its department's key
    expect(ledgerPermKey("Welding", "MB")).toBe("welding.edit");
  });

  it("leave a transformer's row on its department's key — neither line opens the other's", () => {
    expect(ledgerPermKey("Cut", "CF")).toBe("cut.edit");
    expect(ledgerPermKey("Welding", "TN")).toBe("welding.edit");
    expect(ledgerPermKey("Painting", "TC")).toBe("painting.edit");
    expect(ledgerPermKey("ShotBlast", "CF")).toBe("tracker.shp");
    expect(ledgerPermKey("Delivered", "TN")).toBe("tracker.delivered");
    for (const d of [...DEPTS, DELIVERED_STAGE]) {
      for (const item of ITEMS) expect(ledgerPermKey(d, item), `${d} ${item}`).not.toMatch(/^lv\./);
    }
  });

  it("go by the ledger's panel item, not the panel type the plan names", () => {
    // USS / LSS is the order's type (MasterOrder.product) — no ledger row
    // carries it, so it opens nothing on the panels' keys
    for (const type of LV_PRODUCTS) expect(ledgerPermKey("Welding", type)).toBe("welding.edit");
  });

  it("follow the line for closing and importing", () => {
    expect(linePermKey("LV", "status")).toBe("lv.status");
    expect(linePermKey("LV", "import")).toBe("lv.import");
    expect(linePermKey("TR", "status")).toBe("tracker.status");
    expect(linePermKey("TR", "import")).toBe("plans.import");
  });

  it("leave the transformer keys as they were", () => {
    expect(trackerPermKey("ShotBlast")).toBe("tracker.shp");
    expect(shiftPermKey("ShotBlast")).toBe("shifts.shotblast");
  });
});

describe("admins follow their ticks", () => {
  it("start ticked with every access right but no notification and no opt-in choice", () => {
    const notify = PERMISSIONS.filter((p) => p.notify).map((p) => p.key);
    const optIn = PERMISSIONS.filter((p) => p.optIn).map((p) => p.key);
    expect(notify).toEqual([]);
    expect(optIn).toEqual([]);
    for (const k of [...notify, ...optIn]) expect(ACCESS_PERM_KEYS).not.toContain(k);
    expect(ACCESS_PERM_KEYS.length + notify.length + optIn.length).toBe(PERM_KEYS.size);
  });
});

describe("the assistant has no keys of its own", () => {
  it("registers no ai.* key, and drops one still stored on an account", () => {
    expect([...PERM_KEYS].filter((k) => k.startsWith("ai."))).toEqual([]);
    expect([...parsePerms("cut.edit,ai.act.tracker,ai.automations,ai.off.cut.edit,ai.suggestions")]).toEqual(["cut.edit"]);
  });
});

describe("one key per department", () => {
  it("records the worklist and types the tracker column alike", () => {
    for (const d of ["Cut", "Welding", "Painting", "ShotBlast", "Delivered"]) expect(trackerPermKey(d), d).toBe(ledgerPermKey(d, "CF"));
    for (const d of LV_CHAIN.filter((x) => x !== "Delivered")) expect(PERM_KEYS.has(ledgerPermKey(d, "PNL")), d).toBe(true);
  });

  it("gives whoever held either of the old two keys the merged one", () => {
    expect([...parsePerms("tracker.cut")]).toEqual(["cut.edit"]);
    expect([...parsePerms("tracker.weld,tracker.paint")]).toEqual(["welding.edit", "painting.edit"]);
    expect([...parsePerms("lv.tracker.punch,lv.tracker.bend,lv.tracker.weld,lv.tracker.paint")]).toEqual(["lv.punching", "lv.bending", "lv.painting"]);
    // saved again, only the merged keys remain
    expect(serializePerms(parsePerms("tracker.cut,cut.edit,lv.status"))).toBe("cut.edit,lv.status");
    // the panels' old Delivered key is dropped from an account that still stores it
    expect(serializePerms(parsePerms("cut.edit,lv.tracker.delivered"))).toBe("cut.edit");
    for (const old of ["tracker.cut", "tracker.weld", "tracker.paint", "lv.tracker.punch", "lv.tracker.bend", "lv.tracker.weld", "lv.tracker.paint"]) expect(PERM_KEYS.has(old), old).toBe(false);
  });
});

describe("the transformers' Delivered key", () => {
  it("is a real access right — what records Delivered on the Plan Tracker and edits its Daily log rows", () => {
    const key = trackerPermKey(DELIVERED_STAGE);
    expect(key).toBe("tracker.delivered");
    expect(deptPermKey(DELIVERED_STAGE)).toBe(key);
    expect(PERM_KEYS.has(key)).toBe(true);
    expect(ACCESS_PERM_KEYS).toContain(key);
    expect(SEALED_PERM_KEYS.size).toBe(0);
    expect([...parsePerms(key)]).toEqual([key]);
  });

  it("keeps the Close-out log's keys and drops unknown keys", () => {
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
    expect(defaultLineOf(["lv.punching"], true)).toBe("TR");
  });

  it("is the panels' for someone who records only on the panels", () => {
    expect(defaultLineOf(["lv.punching", "lv.bending"], false)).toBe("LV");
    expect(defaultLineOf(["shifts.lv", "consumables.edit"], false)).toBe("LV");
    expect(defaultLineOf(["lv.import", "lv.status"], false)).toBe("LV");
  });

  it("is the transformers' as soon as a transformer key is held too", () => {
    expect(defaultLineOf(["lv.painting", "painting.edit"], false)).toBe("TR");
    expect(defaultLineOf(["lv.status", "tracker.status"], false)).toBe("TR");
    expect(defaultLineOf(["lv.import", "tracker.delivered"], false)).toBe("TR");
    expect(defaultLineOf(["lv.import", "plans.import"], false)).toBe("TR");
  });

  it("is the transformers' for someone tied to neither line", () => {
    expect(defaultLineOf([], false)).toBe("TR");
    expect(defaultLineOf(["consumables.edit", "workers.manage"], false)).toBe("TR");
  });
});

describe("accessStamp — when an open page redraws its bar", () => {
  const base = { isAdmin: false, isOwner: false, perms: "cut.edit,lv.punching", hiddenTabs: "orders,handover" };
  it("reads the same for the same access, whatever the order it is stored in", () => {
    expect(accessStamp(base)).toBe(accessStamp({ ...base, perms: "lv.punching,cut.edit", hiddenTabs: "handover,orders" }));
    // an old key reads as the one it became
    expect(accessStamp({ ...base, perms: "tracker.cut,lv.punching" })).toBe(accessStamp(base));
  });
  it("changes with a key, a screen or the standing", () => {
    const s = accessStamp(base);
    expect(accessStamp({ ...base, perms: "cut.edit" })).not.toBe(s);
    expect(accessStamp({ ...base, hiddenTabs: "orders" })).not.toBe(s);
    expect(accessStamp({ ...base, isAdmin: true })).not.toBe(s);
  });
});
