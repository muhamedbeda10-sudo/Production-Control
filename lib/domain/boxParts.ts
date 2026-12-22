// The parts of a meter box and a panel, and their names: constants only, so a screen that needs a name (componentName.ts)
// does not load the meter box rules (meterBox.ts, which gives them on). Pure.

/** The parts of a meter box, in the plant's own order. */
export const MB_PARTS = ["BOX", "DOOR", "BTM", "ITD", "IBD", "HNG", "GLS", "INS"] as const;
/** The parts of a USS panel. */
export const USS_PARTS = ["SKID", "CASE"] as const;
/** Every part an LV order can be made of. */
export const LV_PARTS = [...MB_PARTS, ...USS_PARTS] as const;
export type MbPart = (typeof LV_PARTS)[number];
/** The parts' names, short — the same for both meter boxes. */
export const MB_PART_LABEL: Record<MbPart, string> = {
  BOX: "Box assy", DOOR: "Main doors", BTM: "Bottom cover assy", ITD: "Inner top door assy",
  IBD: "Inner bottom door assy", HNG: "Hinge cover", GLS: "Door glass holder", INS: "Insulation cover",
  SKID: "Skid", CASE: "Case",
};
