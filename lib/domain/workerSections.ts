// The shop-floor workers' sections and departments — where people are
// registered (the plant's own section names) and the department each section
// records on. Pure: the workers list, the shift log, the consumables and the
// KPIs all read these.

/** The departments a worker can be credited in — the dropdowns' source. The
 *  shift log counts a worker on the days of each of his departments that keeps
 *  a shift record (lib/domain/shifts.ts isRosterDept); LeakTest and Quality
 *  keep none. A department is the coarse stage the app records on; the SECTIONS below
 *  are where the people are actually registered. */
export const WORKER_DEPTS = ["Cut", "Welding", "ShotBlast", "LeakTest", "Painting", "Quality", "Punching", "Bending", "WeldingLV", "PaintingLV"] as const; // WeldingLV keeps no shift record: the panels' welding left the app
export type WorkerDept = (typeof WORKER_DEPTS)[number];

/** The two parts of the workers list: the transformer line and the LV panels line. */
export const WORKER_GROUPS = [
  { key: "TR", label: "Transformers" },
  { key: "LV", label: "LV panels" },
] as const;
export type WorkerGroup = (typeof WORKER_GROUPS)[number]["key"];

/** The sections people are registered in — the plant's own names, in the
 *  order they are listed on the floor. Each belongs to one line and rolls up
 *  to the department the app records on: a laser operator, a bender and a
 *  fin folder are all "Cut" to the worklists and the shift log. The leak
 *  testers and the quality inspectors are registered under a section of the
 *  same code as their department. */
export const WORKER_SECTIONS = [
  { code: "LaserCutTX", label: "Laser Cutting TX", group: "TR", dept: "Cut" },
  { code: "BendingTX", label: "Bending TX", group: "TR", dept: "Cut" },
  { code: "Channels", label: "Channels Fabrication", group: "TR", dept: "Cut" },
  { code: "Fins", label: "Fin Folding", group: "TR", dept: "Cut" },
  { code: "WeldingTX", label: "Welding TX", group: "TR", dept: "Welding" },
  { code: "LeakTest", label: "Leak Testing", group: "TR", dept: "LeakTest" },
  { code: "ShotBlast", label: "Shot Blasting", group: "TR", dept: "ShotBlast" },
  { code: "PaintingTX", label: "Transformer Painting", group: "TR", dept: "Painting" },
  { code: "Quality", label: "Quality Control", group: "TR", dept: "Quality" },
  { code: "LaserCutLV", label: "Laser Cutting LV", group: "LV", dept: "Punching" },
  { code: "Punching", label: "Punching", group: "LV", dept: "Punching" },
  { code: "BendingLV", label: "Bending LV", group: "LV", dept: "Bending" },
  // the panels are no longer welded: nobody is put in this section any more.
  // It stays for the names of the people once in it and of what they were
  // handed (the consumables' records and limits) — no shift log, no figures.
  { code: "WeldingLV", label: "Welding USS/LV", group: "LV", dept: "WeldingLV", retired: true },
  { code: "PaintingLV", label: "USS Painting", group: "LV", dept: "PaintingLV" },
] as const satisfies readonly { code: string; label: string; group: WorkerGroup; dept: WorkerDept; retired?: true }[];
export type WorkerSection = (typeof WORKER_SECTIONS)[number]["code"];

export function isWorkerSection(x: string): x is WorkerSection {
  return WORKER_SECTIONS.some((s) => s.code === x);
}

/** A section the plant no longer has: kept for its records' names, offered to nobody new. */
export function isRetiredSection(code: string): boolean {
  return WORKER_SECTIONS.some((s) => s.code === code && "retired" in s);
}
/** The sections a worker can be put in. */
export const OPEN_SECTIONS = WORKER_SECTIONS.filter((s) => !("retired" in s));

/** Section codes stored before the sections existed — a bare department —
 *  read as that department's first section, so nobody drops off the list. */
export const LEGACY_SECTION: Record<string, WorkerSection> = { Cut: "LaserCutTX", Welding: "WeldingTX", Painting: "PaintingTX" };

export function sectionLabel(code: string): string {
  return WORKER_SECTIONS.find((s) => s.code === code)?.label ?? code;
}

/** The department a section records on. */
export function sectionDept(code: WorkerSection): WorkerDept {
  return WORKER_SECTIONS.find((s) => s.code === code)!.dept;
}

export const WORKER_DEPT_LABEL: Record<WorkerDept, string> = {
  Cut: "Fabrication",
  Welding: "Welding",
  ShotBlast: "Shot blast",
  LeakTest: "Leak test",
  Painting: "Painting",
  Quality: "Quality",
  Punching: "LV punching",
  Bending: "LV bending",
  WeldingLV: "LV welding",
  PaintingLV: "LV painting",
};

/** Normalize a worker's badge number. It is typed by hand on a noisy floor, so
 *  "100 058" and "100058" have to be the same man. Lives here rather than in
 *  the server layer because the picker matches on it in the browser too. */
export function normalizeEmpId(raw: string): string {
  return String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "");
}
