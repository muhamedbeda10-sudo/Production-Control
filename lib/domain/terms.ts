// The words people read for the transformer departments and stages (#287, docs/naming.md): one spelling each, here.
// The codes they are stored under (Cut, ShotBlast, SHB, the permission key "shifts.shotblast") stay in code and data.
// GLOSSARY.md is the vocabulary; its display name for the shot-blast stage is "Shot blasting", while the screens still
// write "Shot Blast": bringing them to the glossary moves what people read, so it is a naming change of its own, made
// in SHOT_BLAST alone.
import type { Dept, TrackerStage } from "./constants";

/** The shot-blast stage as the screens name it today (GLOSSARY.md: "Shot blasting"). */
export const SHOT_BLAST = "Shot Blast";

/** DISPLAY names only — the stored dept value stays "Cut" so every existing
 *  handover row, permission key and plan keeps working untouched. */
export const DEPT_LABELS: Record<Dept, string> = {
  Cut: "Fabrication",
  Welding: "Welding",
  ShotBlast: SHOT_BLAST,
  Painting: "Painting",
};
export function deptLabel(dept: string): string {
  return DEPT_LABELS[dept as Dept] ?? dept;
}

/** Display name for the finishing stage where one column stands for a
 *  component's LAST stage: painting, or shot blast for the core. */
export const FINISHING_LABEL = `Painting & ${SHOT_BLAST}`;

/** A stage's short column label (Fab / Weld / SHB / Paint / Dlvd). */
export const STAGE_SHORT: Record<TrackerStage, string> = { Cut: "Fab", Welding: "Weld", ShotBlast: "SHB", Painting: "Paint", Delivered: "Dlvd" };
/** What a stage did to a piece, for sentences ("6 of 10 shot blasted"). */
export const STAGE_DONE_WORD: Record<TrackerStage, string> = { Cut: "fabricated", Welding: "welded", ShotBlast: "shot blasted", Painting: "painted", Delivered: "delivered" };

/** Whether a paper's stage is the shot blasting (the engine's "Shot Blasting", a paper's "Shot blast", any case). */
export const isShotBlastStage = (stage: string): boolean => /^shot blast/i.test(stage);

/** An engine stage's short word where space is tight (the BoM map's stage chips, #536): Cutting -> Cut … Delivery ->
 *  Dlvd; a stage without one (a meter box's welding steps) as it is. */
export function engineStageShort(stage: string): string {
  if (isShotBlastStage(stage)) return "SHB";
  return ({ cutting: "Cut", bending: "Bend", welding: "Weld", painting: "Paint", delivery: "Dlvd", punching: "Punch" } as Record<string, string>)[stage.trim().toLowerCase()] ?? stage;
}
