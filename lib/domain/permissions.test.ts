import { describe, expect, it } from "vitest";
import { AI_AREA_RIGHTS, AI_BLOCK_PREFIX, AI_MIRRORED_KEYS, AI_RIGHTS_APART, aiBlockKey, aiUsablePerms, ACCESS_PERM_KEYS, MATERIAL_ACTUAL_PERM, MATERIAL_REMOVE_PERM, accessStamp, AI_PERM_GROUPS, AI_PERM_KEYS, PERMISSIONS, defaultLineOf, PERM_ALERTS, PERM_KEYS, SEALED_PERM_KEYS, bayPermKeys, deptPermKey, ledgerPermKey, linePermKey, machineLinePermKey, mayScheduleLine, parsePerms, serializePerms, shiftPermKey, trackerPermKey, withAiPerms, withoutAiChange } from "./permissions";
import { ACCESS_AREAS, RETIRED_PERM_KEYS } from "./accessAreas";
import { DELIVERED_STAGE, DEPTS, ITEMS } from "./constants";
import { LV_CHAIN, LV_PRODUCTS } from "./lv";
import { MANUAL_ITEM } from "./manualJob";

describe("the panels' own keys", () => {
  it("are all registered, so the Users page offers them and parsePerms keeps them", () => {
    for (const k of ["lv.punching", "lv.bending", "lv.painting", "lv.tracker.delivered", "lv.status", "lv.import", "shifts.lv"]) {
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
    expect(ledgerPermKey("Delivered", "PNL")).toBe("lv.tracker.delivered");
    // each a key the Users page can tick — one outside the catalog would
    // quietly make the row admin-only
    for (const d of LV_CHAIN) expect(PERM_KEYS.has(ledgerPermKey(d, "PNL")), d).toBe(true);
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
    expect(machineLinePermKey("Cut", "MB-HNG")).toBe(bayPermKeys("Cut").lv);
    expect(machineLinePermKey("Welding", "MB-HNG")).toBeNull(); // the welding bay takes no panel, whole or in parts
    expect(mayScheduleLine({ tr: true, lv: false }, "MB-BTM")).toBe(false);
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

  it("schedule a panel on the shared machines by the stage the bay works, never by the bay's key", () => {
    expect(machineLinePermKey("Cut", "PNL")).toBe("lv.punching"); // the punches punch it
    expect(machineLinePermKey("Welding", "PNL")).toBeNull(); // the welding bay takes no panels
    expect(machineLinePermKey("Painting", "PNL")).toBe("lv.painting");
    expect(machineLinePermKey("ShotBlast", "PNL")).toBeNull(); // takes no panels: no one's
    // a transformer part, and the bay's own jobs, stay the bay's
    expect(machineLinePermKey("Cut", "CF")).toBe("cut.edit");
    expect(machineLinePermKey("Welding", "TN")).toBe("welding.edit");
    expect(machineLinePermKey("Painting", "TC")).toBe("painting.edit");
    expect(machineLinePermKey("ShotBlast", "CF")).toBe("tracker.shp");
    expect(machineLinePermKey("Cut", MANUAL_ITEM)).toBe("cut.edit");
  });

  it("give each bay one key per line, every one of them tickable", () => {
    expect(bayPermKeys("Cut")).toEqual({ tr: "cut.edit", lv: "lv.punching" });
    expect(bayPermKeys("Welding")).toEqual({ tr: "welding.edit", lv: null });
    expect(bayPermKeys("Painting")).toEqual({ tr: "painting.edit", lv: "lv.painting" });
    expect(bayPermKeys("ShotBlast")).toEqual({ tr: "tracker.shp", lv: null });
    for (const bay of ["Cut", "Welding", "Painting", "ShotBlast"]) {
      for (const key of Object.values(bayPermKeys(bay))) if (key) expect(PERM_KEYS.has(key), key).toBe(true);
    }
  });

  it("let one line's keys schedule that line's work and none of the other's", () => {
    const transformers = { tr: true, lv: false };
    const panels = { tr: false, lv: true };
    expect(mayScheduleLine(transformers, "CF")).toBe(true);
    expect(mayScheduleLine(transformers, MANUAL_ITEM)).toBe(true);
    expect(mayScheduleLine(transformers, "PNL")).toBe(false);
    expect(mayScheduleLine(panels, "PNL")).toBe(true);
    expect(mayScheduleLine(panels, "CF")).toBe(false);
    expect(mayScheduleLine(panels, MANUAL_ITEM)).toBe(false);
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
    expect(notify.sort()).toEqual(["ai.suggestions"]);
    // "small changes without asking" is gone: every change but a deletion runs at once
    expect(optIn).toEqual([]);
    for (const k of [...notify, ...optIn]) expect(ACCESS_PERM_KEYS).not.toContain(k);
    const blocks = PERMISSIONS.filter((p) => p.aiBlock).map((p) => p.key);
    for (const k of blocks) expect(ACCESS_PERM_KEYS).not.toContain(k);
    expect(ACCESS_PERM_KEYS.length + notify.length + optIn.length + blocks.length).toBe(PERM_KEYS.size);
  });
});

describe("the assistant's keys", () => {
  it("are registered, one per area, plus deletions, automations and the morning review", () => {
    for (const k of ["ai.act.tracker", "ai.act.machines", "ai.act.simulator", "ai.act.data", "ai.act.delete", "ai.automations", "ai.automations.act", "ai.suggestions", "simulator.edit"]) {
      expect(PERM_KEYS.has(k), k).toBe(true);
    }
  });
  it("hand the owner every right but the morning review — that one is ticked by hand, and the retired choice is no key", () => {
    expect(ACCESS_PERM_KEYS).toContain("ai.act.delete");
    expect(PERM_KEYS.has("ai.act.noconfirm")).toBe(false);
    expect(ACCESS_PERM_KEYS).not.toContain("ai.suggestions");
  });
});

describe("the person's rights under the assistant's kinds of change", () => {
  const kinds = AI_PERM_GROUPS.find((g) => g.title === "Changes it may prepare")!.keys;
  it("name every kind of change, and only rights the assistant can be kept off", () => {
    expect(Object.keys(AI_AREA_RIGHTS).sort()).toEqual([...kinds].sort());
    for (const ks of Object.values(AI_AREA_RIGHTS)) for (const k of ks) expect(AI_MIRRORED_KEYS, k).toContain(k);
  });
  it("leave no right out: each is under a kind of change or listed apart", () => {
    const shown = new Set([...Object.values(AI_AREA_RIGHTS).flat(), ...AI_RIGHTS_APART]);
    for (const k of AI_MIRRORED_KEYS) expect(shown.has(k), k).toBe(true);
    expect(AI_RIGHTS_APART).toEqual(expect.arrayContaining(["material.history", "tasks.assign"]));
  });
  it("put a department's key under both the tracker and the machines it schedules — LV Bending has no machines", () => {
    expect(AI_AREA_RIGHTS["ai.act.tracker"]).toEqual(expect.arrayContaining(["cut.edit", "lv.punching", "lv.bending"]));
    expect(AI_AREA_RIGHTS["ai.act.machines"]).toEqual(expect.arrayContaining(["cut.edit", "lv.punching", "machines.manage"]));
    expect(AI_AREA_RIGHTS["ai.act.machines"]).not.toContain("lv.bending");
    expect(AI_AREA_RIGHTS["ai.act.material"]).toEqual([MATERIAL_ACTUAL_PERM, MATERIAL_REMOVE_PERM]);
  });
});

describe("one key per department", () => {
  it("records the worklist and types the tracker column alike", () => {
    for (const d of ["Cut", "Welding", "Painting", "ShotBlast", "Delivered"]) expect(trackerPermKey(d), d).toBe(ledgerPermKey(d, "CF"));
    for (const d of LV_CHAIN) expect(PERM_KEYS.has(ledgerPermKey(d, "PNL")), d).toBe(true);
  });

  it("gives whoever held either of the old two keys the merged one", () => {
    expect([...parsePerms("tracker.cut")]).toEqual(["cut.edit"]);
    expect([...parsePerms("tracker.weld,tracker.paint")]).toEqual(["welding.edit", "painting.edit"]);
    expect([...parsePerms("lv.tracker.punch,lv.tracker.bend,lv.tracker.weld,lv.tracker.paint")]).toEqual(["lv.punching", "lv.bending", "lv.painting"]);
    // saved again, only the merged keys remain
    expect(serializePerms(parsePerms("tracker.cut,cut.edit,lv.tracker.delivered"))).toBe("cut.edit,lv.tracker.delivered");
    for (const old of ["tracker.cut", "tracker.weld", "tracker.paint", "lv.tracker.punch", "lv.tracker.bend", "lv.tracker.weld", "lv.tracker.paint"]) expect(PERM_KEYS.has(old), old).toBe(false);
  });
});

describe("keeping the assistant off a right", () => {
  it("has one block per access right of the person's, never ticked in bulk nor held by the owner", () => {
    expect(AI_MIRRORED_KEYS).toContain("cut.edit");
    expect(AI_MIRRORED_KEYS).toContain("tracker.delivered");
    expect(AI_MIRRORED_KEYS.some((k) => k.startsWith("ai."))).toBe(false);
    expect(AI_MIRRORED_KEYS).not.toContain("ai.suggestions");
    for (const k of AI_MIRRORED_KEYS) {
      expect(PERM_KEYS.has(aiBlockKey(k)), k).toBe(true);
      expect(ACCESS_PERM_KEYS).not.toContain(aiBlockKey(k));
      expect(AI_PERM_KEYS).toContain(aiBlockKey(k));
    }
  });

  it("takes the blocked rights off what the assistant may use, and nothing else", () => {
    const held = parsePerms(`cut.edit,welding.edit,calendar.manage,ai.act.tracker,${aiBlockKey("welding.edit")},${aiBlockKey("painting.edit")}`);
    const usable = aiUsablePerms(held);
    expect(usable.has("cut.edit")).toBe(true);
    expect(usable.has("calendar.manage")).toBe(true);
    expect(usable.has("ai.act.tracker")).toBe(true);
    expect(usable.has("welding.edit")).toBe(false);
    // a block on a right the person lacks gives nothing
    expect(usable.has("painting.edit")).toBe(false);
  });

  it("survives the Users page's save, and AI assistant settings replaces it", () => {
    const stored = `cut.edit,ai.act.tracker,${aiBlockKey("cut.edit")}`;
    expect(parsePerms(withoutAiChange(stored, ["cut.edit", "welding.edit"])).has(aiBlockKey("cut.edit"))).toBe(true);
    expect(parsePerms(withAiPerms(stored, ["ai.act.tracker"])).has(aiBlockKey("cut.edit"))).toBe(false);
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
  it("shows every key but the assistant's and the retired ones exactly once, area by area", () => {
    const shown = [...ACCESS_AREAS.flatMap((a) => a.edit.map((i) => i.id)), ...PERM_ALERTS];
    expect(new Set(shown).size).toBe(shown.length);
    expect(new Set([...shown, ...AI_PERM_KEYS, ...RETIRED_PERM_KEYS])).toEqual(PERM_KEYS);
    for (const k of AI_PERM_KEYS) expect(shown).not.toContain(k);
  });

  it("has every key once in the catalogue", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("the assistant's keys and the rest", () => {
  it("are all grouped on AI assistant settings, once each", () => {
    const grouped = AI_PERM_GROUPS.flatMap((g) => g.keys);
    expect(new Set(grouped).size).toBe(grouped.length);
    // the blocks (one per right of the person's) are laid out apart, right by right
    expect(grouped.sort()).toEqual(AI_PERM_KEYS.filter((k) => !k.startsWith(AI_BLOCK_PREFIX)).sort());
  });

  it("are written each by its own page, never the other's", () => {
    const stored = "cut.edit,tracker.status,ai.act.tracker,ai.automations";
    // AI assistant settings: only the assistant's keys change
    expect(withAiPerms(stored, ["ai.act.data", "cut.edit"])).toBe("cut.edit,tracker.status,ai.act.data");
    expect(withAiPerms(stored, [])).toBe("cut.edit,tracker.status");
    // Users & Permissions: everything but the assistant's
    expect(withoutAiChange(stored, ["welding.edit", "ai.act.delete"])).toBe("welding.edit,ai.act.tracker,ai.automations");
    expect(withoutAiChange(stored, [])).toBe("ai.act.tracker,ai.automations");
  });
});

describe("the line a screen opens on for a person", () => {
  it("is the transformers' for admins, whatever they hold", () => {
    expect(defaultLineOf(["lv.punching"], true)).toBe("TR");
  });

  it("is the panels' for someone who records only on the panels", () => {
    expect(defaultLineOf(["lv.punching", "lv.bending"], false)).toBe("LV");
    expect(defaultLineOf(["shifts.lv", "consumables.edit"], false)).toBe("LV");
    expect(defaultLineOf(["lv.import", "lv.tracker.delivered"], false)).toBe("LV");
  });

  it("is the transformers' as soon as a transformer key is held too", () => {
    expect(defaultLineOf(["lv.painting", "painting.edit"], false)).toBe("TR");
    expect(defaultLineOf(["lv.status", "tracker.status"], false)).toBe("TR");
    expect(defaultLineOf(["lv.import", "tracker.delivered"], false)).toBe("TR");
    expect(defaultLineOf(["lv.import", "plans.import"], false)).toBe("TR");
  });

  it("is the transformers' for someone tied to neither line", () => {
    expect(defaultLineOf([], false)).toBe("TR");
    expect(defaultLineOf(["consumables.edit", "calendar.manage"], false)).toBe("TR");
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
