// Routing (#762): the steps each component of a plan line passes, in order, with the machines a paper may name for each
// step and the step the component is finished at; a part (Parts #) whose route differs has steps of its own. The one
// source of a component's stages: the engine reads which stages it passes (`noStage`), where it is finished
// (`finishOf`) and whether it is pressed (`pressed`) from it, and the papers are checked against it (`offRoute`). The
// rows are Planning library › Factory settings › Routing (`LibRouting`); `DEFAULT_ROUTING` is the seed the table started
// from and what an old inputs export (no routing table) reads. Pure, imports nothing.

/** The meter box's welding steps (Beda 05-12): one of a component's route closes its welding and moves the plan's
 *  Weld column (`Routing.recorded`: the step marked to close it from the row's day, else the route's last; Grinding,
 *  the main door's Stud Welding up to 20-12); the others are steps. */
export const MB_WSTEPS = ["Stud Welding", "Spot Welding", "Assembly Welding", "Full Welding", "Grinding"];
/** Its own recorded stage (Beda 06-12): reported, never moves a plan column. */
export const SHOT = "Shot Blasting";
/** Every stage a paper records, in the order the work goes (the one list; papers and routing steps name these): the plan
 *  stages, a meter box's Pressing and welding steps, and Shot Blasting. */
export const RECORD_STAGES = ["Cutting", "Bending", "Pressing", "Welding", ...MB_WSTEPS, SHOT, "Painting", "Delivery"];
/** The meter-box welding step a stage names ('' when it is none). */
export const isWStep = (s: unknown): string => MB_WSTEPS.find((w) => String(s).toLowerCase() === w.toLowerCase()) ?? "";
const isText = (s: unknown, w: string): boolean => typeof s === "string" && s.toLowerCase() === w.toLowerCase();
/** The plan stage a recorded stage moves (the one map, #276): a meter box's Pressing its Bending slot, its Grinding its
 *  Welding; any other stage itself. */
export const planStageOf = <T>(s: T): T | "Bending" | "Welding" => (isText(s, "Pressing") ? "Bending" : isWStep(s) === "Grinding" ? "Welding" : s);

/** The LV plan's panel products, each a plan line of the engine (its word for the line), in their order. LSS (#1150) and
 *  SLP (#1156) are made as PSS (Beda 17-12). The one list: every place that names the panels reads it. */
export const LV_PANELS = ["USS", "PSS", "LSS", "SLP"] as const;
/** The panels every month's summary lists; the others only in a month that plans them. */
export const LV_PANELS_ALWAYS: readonly string[] = ["USS", "PSS"];
/** The plan lines routing is kept for (the engine's words; the panels are the LV line). */
export const ROUTING_LINES = ["TX", "MB", ...LV_PANELS] as const;

/** One step of a route: a component's (`partNo` 0) or one part's of it (its Parts #, the same on every map of the
 *  line: a meter box's DMB and SMB maps number their parts alike). `machines`: the paper machine names allowed, comma
 *  separated ('' = any, or by hand). `finish`: the component is complete after this step (the engine reads it for TR,
 *  the one line whose components finish at different stages; MB and LV components finish at Painting). `closesFrom`: the
 *  day (YYYY-MM-DD) from which this welding step closes the component's welding ('' = not marked; ADR 0128); on a Shot Blasting step after the
 *  finish, the day from which a unit waits for the component's blasting before it is done (ADR 0135). */
export interface RouteStep {
  line: string; component: string; partNo: number; step: number; stage: string; machines: string; finish: boolean; note: string; closesFrom?: string;
}
/** A part's own steps are its stages before welding (cut, bent, pressed); from welding on it goes with its component. */
const OWN_STAGES = new Set(["cutting", "bending", "pressing"]);

/** A paper row as the route check reads it: its line (TR / TX, LV, USS, PSS, MB), component, Parts # (none = the
 *  component), stage and machine as written. */
export interface RoutedRow { line: string; component: string; partNos: readonly number[]; stage: string; machine: string }

export interface Routing {
  readonly steps: readonly RouteStep[];
  /** A component that has a route and no step moving this plan stage (a meter box's Glass is never welded): the stage
   *  has no row of it. A component with no route passes every stage. */
  noStage(line: unknown, component: unknown, planStage: unknown): boolean;
  /** The plan stage a component is finished at: its finish step's; '' when its route has none (not made here: the
   *  transformer's Mono Frame, Drain Valve); Painting for a component with no route. */
  finishOf(line: unknown, component: unknown): string;
  /** From a day (YYYY-MM-DD) marked on its Shot Blasting step (`closesFrom`), a unit waits for this component's blasting
   *  before it counts as done, though the component's own figures still finish at `finishOf` (the core frame, ADR 0135). */
  waitsForShot(line: unknown, component: unknown, day: string): boolean;
  /** Its route presses it: its Pressing step takes the plan's Bending slot (the meter box's BODY and BOTT). */
  pressed(line: unknown, component: unknown): boolean;
  /** What a paper row of it on a day (YYYY-MM-DD) moves: the plan stage and whether it is only a welding step. Its
   *  welding closes at the step marked to close it from the latest day up to the row's (`closesFrom`: the main door's
   *  Grinding from 21-12, ADR 0128), else at the last meter-box welding step on its route (the main door's Stud Welding
   *  before, Beda 15-12; Grinding for the rest and with none), which moves Welding (`planStageOf` otherwise); a step moves no plan column: another welding step, or
   *  a plain 'Welding' (the MB summary total = its grinding) of a part whose welding closes at another step, read as
   *  its Grinding. */
  recorded<T>(line: unknown, component: unknown, stage: T, day: string): { stage: T | string; step: boolean };
  /** The step a part takes at a stage: a part with steps of its own takes its stages before welding from them only,
   *  every other stage from its component; the stage as written first, else a step moving the same plan stage (a box's
   *  Bending is its Pressing, a plain Welding its Grinding). Null: off its route. */
  stepFor(line: unknown, component: unknown, partNo: number, stage: unknown): RouteStep | null;
  /** Why a paper row is off its route (a stage it does not pass, a machine its step does not use), else null; a row of
   *  a component with no route, or with no stage, is never off route. */
  offRoute(r: RoutedRow): string | null;
}

const key = (x: unknown) => String(x ?? "").trim().toLowerCase();
/** The routing lines a line word reads: TR is the engine's TX, LV its panels. */
export function routingLines(line: unknown): string[] {
  const l = key(line).toUpperCase();
  return l === "TR" ? ["TX"] : l === "LV" ? [...LV_PANELS] : [l];
}
/** A machine cell as its names: a paper may write two ("B5-23 / B5-22"). */
export const machineNames = (m: string): string[] => m.split(/[,/]/).map((x) => x.trim()).filter(Boolean);
/** The ways a paper may write one machine: "Bodor 1 (B4-09)" is also "Bodor 1" or its asset code "B4-09". */
export const machineKeys = (name: string): string[] => {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(name);
  return [key(name), ...(m ? [key(m[1]), key(m[2])] : [])].filter(Boolean);
};

export function routingOf(steps: readonly RouteStep[]): Routing {
  const comp = new Map<string, RouteStep[]>(), part = new Map<string, RouteStep[]>();
  for (const s of [...steps].sort((a, b) => a.step - b.step)) {
    const k = `${key(s.line)}|${key(s.component)}`, m = s.partNo ? part : comp, mk = s.partNo ? `${k}|${s.partNo}` : k;
    m.set(mk, [...(m.get(mk) ?? []), s]);
  }
  const compSteps = (line: unknown, component: unknown): RouteStep[] | undefined => {
    for (const l of routingLines(line)) { const s = comp.get(`${key(l)}|${key(component)}`); if (s) return s; }
    return undefined;
  };
  const pick = (list: readonly RouteStep[] | undefined, stage: unknown): RouteStep | null => {
    if (!list) return null;
    return list.find((s) => key(s.stage) === key(stage)) ?? list.find((s) => key(planStageOf(s.stage)) === key(planStageOf(stage))) ?? null;
  };
  const stepIn = (line: string, component: unknown, partNo: number, stage: unknown): RouteStep | null => {
    const k = `${key(line)}|${key(component)}`, own = partNo ? part.get(`${k}|${partNo}`) : undefined;
    if (own && OWN_STAGES.has(key(stage))) return pick(own, stage); // a part's own route alone: a lock spacer is never bent
    return pick(comp.get(k), stage);
  };
  const closeOf = (list: readonly RouteStep[] | undefined, day: string): string => {
    const weld = (list ?? []).filter((x) => isWStep(x.stage));
    const from = weld.filter((x) => x.closesFrom && x.closesFrom <= day).sort((a, b) => (a.closesFrom! < b.closesFrom! ? -1 : 1));
    return isWStep((from.at(-1) ?? weld.at(-1))?.stage) || "Grinding";
  };
  const known = (line: string, component: unknown) => comp.has(`${key(line)}|${key(component)}`)
    || [...part.keys()].some((k) => k.startsWith(`${key(line)}|${key(component)}|`));

  function offIn(line: string, r: RoutedRow): string | null {
    const wrote = machineNames(r.machine);
    for (const n of r.partNos.length ? r.partNos : [0]) {
      const who = `${r.component}${n ? ` #${n}` : ""}`, s = stepIn(line, r.component, n, r.stage);
      if (!s) return `${r.stage} is not on the route of ${who}`;
      const may = new Set(machineNames(s.machines).flatMap(machineKeys));
      const bad = may.size ? wrote.filter((m) => !machineKeys(m).some((k) => may.has(k))) : [];
      if (bad.length) return `${r.machine} is not a ${s.stage} machine of ${who} (its route: ${s.machines})`;
    }
    return null;
  }

  return {
    steps,
    noStage(line, component, planStage) {
      const s = compSteps(line, component);
      return !!s && !s.some((x) => key(planStageOf(x.stage)) === key(planStage));
    },
    finishOf(line, component) {
      const s = compSteps(line, component);
      if (!s) return "Painting";
      const f = s.find((x) => x.finish);
      return f ? String(planStageOf(f.stage)) : "";
    },
    waitsForShot(line, component, day) {
      return !!day && !!compSteps(line, component)?.some((x) => key(x.stage) === key(SHOT) && !!x.closesFrom && x.closesFrom <= day);
    },
    pressed(line, component) { return !!compSteps(line, component)?.some((x) => key(x.stage) === "pressing"); },
    recorded(line, component, stage, day) {
      const close = closeOf(compSteps(line, component), day);
      const s = close !== "Grinding" && isText(stage, "Welding") ? "Grinding" : stage, ws = isWStep(s);
      if (!ws) return { stage: planStageOf(stage), step: false };
      return ws === close ? { stage: "Welding", step: false } : { stage: s, step: true };
    },
    stepFor(line, component, partNo, stage) {
      for (const l of routingLines(line)) { const s = stepIn(l, component, partNo, stage); if (s) return s; }
      return null;
    },
    offRoute(r) {
      if (!r.stage.trim() || !r.component.trim()) return null;
      const lines = routingLines(r.line).filter((l) => known(l, r.component));
      if (!lines.length) return null;
      // off route only when it is off every line it may be (an LV row: USS or PSS)
      let why: string | null = null;
      for (const l of lines) { const w = offIn(l, r); if (!w) return null; why = why ?? w; }
      return why;
    },
  };
}

// ---- the seed (#762): the engine's rules as they were (which stages, the press, the finishing stage), the MB forms of
// 14-12 (per code: the box and bottom cover Blanking -> MB Press, brackets GF / Blanking -> B5 benders) and the machines
// the papers named up to 14-12 ----
type Seed = [stage: string, machines?: string, finish?: boolean, note?: string, closesFrom?: string];
const TX_CUT = "Bodor 1 (B4-09), Bodor 2 (B4-10), Hegstar, Saw, GF";
const TX_BEND = "B5-24, B5-26";
const txPainted: Seed[] = [["Cutting", TX_CUT, false, "the machine of each part: Planning library › Cut parts (machine)"], ["Bending", TX_BEND], ["Welding"], [SHOT], ["Painting", "", true], ["Delivery", "", false, "to Area 2 (MTR)"]];
const LV_CUT = "Punch 1, Punch 2, Punch 3, B4-05, B4-06";
const STUD = "Stud Welding", DOOR_STUD = "moved the plan's Weld column up to 20-12 (Beda 15-12)";
const DOOR_GRIND: Seed = ["Grinding", "", false, "moves the plan's Weld column from 21-12 (Beda 22-12)", "2026-12-21"];

const SEED: Record<string, Record<string, Seed[]>> = {
  TX: {
    "Core": [["Cutting", TX_CUT, false, "the machine of each part: Planning library › Cut parts (machine)"], ["Bending", TX_BEND], ["Welding", "", true, "the core frame is finished at welding"], [SHOT], ["Painting"], ["Delivery", "", false, "to Area 2 (MTR)"]],
    "Top Cover": txPainted, "Tank": txPainted, "Cable Box": txPainted, "Mono Box": txPainted, "Arrester Bracket": txPainted,
    "Fins": [["Welding", "Fin machine", true, "folded on the fin machine"], ["Delivery", "", false, "to Area 2 (MTR)"]],
    "Mono Frame": [[SHOT, "", false, "not made in the tracked area: pieces only"], ["Painting", "", false, "pieces only"], ["Delivery", "", false, "to Area 2 (MTR)"]],
    "Drain Valve": [["Delivery", "", false, "not made in the tracked area"]],
  },
  MB: {
    "BODY": [["Cutting", "Blanking, GF"], ["Pressing", "MB Press", false, "the box; its brackets are bent (their own steps)"], ["Stud Welding", "", false, "auto stud machine or by hand"], ["Spot Welding"], ["Assembly Welding", "", false, "wire mesh, assembly (by hand or the robot)"], ["Full Welding", "", false, "corners"], ["Grinding", "", false, "moves the plan's Weld column"], ["Painting", "", true], ["Delivery"]],
    "BOTT": [["Cutting", "Blanking, GF"], ["Pressing", "MB Press", false, "the bottom cover; its width member is bent"], ["Spot Welding"], ["Assembly Welding", "", false, "wire mesh"], ["Full Welding", "", false, "Bottom B welding"], ["Grinding", "", false, "moves the plan's Weld column"], ["Painting", "", true], ["Delivery"]],
    "M. D.": [["Cutting", "Blanking, GF"], ["Bending", "B5-19, B5-23, B5-28, B5-29"], ["Spot Welding"], ["Full Welding", "", false, "corners (by hand or the robot)"], DOOR_GRIND, [STUD, "", false, DOOR_STUD], ["Painting", "", true], ["Delivery"]],
    "IN. D. T": [["Cutting", "GF, Punch 3, Punching"], ["Bending", "B5-22, B5-23, B5-28, B5-29"], ["Stud Welding"], ["Assembly Welding", "", false, "hinges, lock"], ["Grinding", "", false, "moves the plan's Weld column"], ["Painting", "", true], ["Delivery"]],
    "IN. D. B": [["Cutting", "GF, Punch 3, Punching"], ["Bending", "B5-22, B5-23, B5-25, B5-28"], ["Stud Welding"], ["Assembly Welding", "", false, "hinges"], ["Grinding", "", false, "moves the plan's Weld column"], ["Painting", "", true], ["Delivery"]],
    "HNG COV": [["Cutting", "GF, Blanking"], ["Bending", "B5-19, B5-21, B5-22"], ["Stud Welding"], ["Full Welding"], ["Grinding", "", false, "moves the plan's Weld column"], ["Painting", "", true], ["Delivery"]],
    "Glass": [["Cutting", "Blanking, GF"], ["Bending", "B5-21, B5-23"], ["Painting", "", true, "never welded"], ["Delivery"]],
    "Aluminum": [["Cutting", "Punch 4 (SMB doors), Punching"], ["Bending", "B5-21, B5-23, B5-26"], ["Painting", "", true, "never welded"], ["Delivery"]],
  },
};
const LV_SEED: Record<string, Seed[]> = {
  "ENCLOSURE": [["Cutting", LV_CUT], ["Bending"], ["Welding"], ["Painting", "", true], ["Delivery"]],
  "SKID BASE": [["Cutting", LV_CUT], ["Bending"], ["Welding"], ["Painting", "", true], ["Delivery"]],
};
const BRACKET: Seed[] = [["Cutting", "GF, Blanking"], ["Bending", "B5-19, B5-22, B5-23, B5-28", false, "bent as pieces, welded with the box"]];
/** A meter box part's own steps (MB forms rev 3, 14-12): the steps it takes before it goes with its component. */
const MB_PARTS: [component: string, partNo: number, steps: Seed[]][] = [
  ["BODY", 1, [["Cutting", "Blanking", false, "box blank 402-07-MB-00072 / 00083"], ["Pressing", "MB Press", false, "pressed 401-01-MB-00009 / 00008"]]],
  ["BODY", 2, [["Cutting", "Blanking", false, "top plate, for the press"], ["Pressing", "MB Press"]]],
  ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n): [string, number, Seed[]] => ["BODY", n, BRACKET]),
  ["BODY", 13, [["Cutting", "GF", false, "door stopper bracket-3: not bent"]]],
  ["BOTT", 1, [["Cutting", "Blanking", false, "bottom cover blank 402-07-MB-00076 / 00065"], ["Pressing", "MB Press", false, "pressed 401-01-MB-00010 / 00007"]]],
  ["BOTT", 2, [["Cutting", "GF"], ["Bending", "B5-19, B5-22, B5-23", false, "bottom width member"]]],
  ["M. D.", 1, [["Cutting", "Blanking", false, "main door"], ["Bending", "B5-29"]]],
  ["M. D.", 2, [["Cutting", "GF", false, "door stopper bracket-2"], ["Bending", "B5-19, B5-28"]]],
  ["IN. D. T", 1, [["Cutting", "GF, Punch 3"], ["Bending", "B5-22, B5-23, B5-29"]]],
  ["IN. D. T", 2, [["Cutting", "GF", false, "lock spacer: not bent"]]],
  ["IN. D. B", 1, [["Cutting", "GF, Punch 3"], ["Bending", "B5-22, B5-25, B5-28"]]],
];

const rowsOf = (line: string, component: string, partNo: number, seed: readonly Seed[]): RouteStep[] =>
  seed.map(([stage, machines = "", finish = false, note = "", closesFrom = ""], i) => ({ line, component, partNo, step: i + 1, stage, machines, finish, note, closesFrom }));

/** The seed: the routing the table started from (the engine's rules up to #762), and what an old export reads; a
 *  component's own parts follow it. */
export const DEFAULT_ROUTING: readonly RouteStep[] = [
  ...Object.entries(SEED).flatMap(([line, comps]) => Object.entries(comps).flatMap(([c, s]) => [
    ...rowsOf(line, c, 0, s),
    ...(line === "MB" ? MB_PARTS.filter(([pc]) => pc === c).flatMap(([, n, ps]) => rowsOf(line, c, n, ps)) : []),
  ])),
  ...LV_PANELS.flatMap((line) => Object.entries(LV_SEED).flatMap(([c, s]) => rowsOf(line, c, 0, s))),
];
