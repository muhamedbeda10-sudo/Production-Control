// The plan of the machines, worked out (ADR 0153): which machine takes which work (R044), in which turn (R045), how much of
// it on which working day at the machine's own speed (R043), around the days a person approved (R046), and how an approved
// day went by the papers (R047). Read beside the engine's figures: it changes none of them. Pure.
import { machineKeys } from "@/lib/domain/rules/routing";
import { partKeys, partsText, type ApprovedJob, type Job, type JobOutcome, type MachinePlan, type Measure, type Placed, type Resource, type ResourcePlan, type Speed, type Work, type WorkPart } from "@/lib/domain/machinePlan";
import { machineName, medianOf, USUAL } from "./machineDays";

const lc = (s: string) => s.trim().toLowerCase();
const DUST = 1e-9;

// ---------- how fast (R043) ----------

/** What a machine made on a day, in one measure. */
export interface MadeRow { day: string; machine: string; unit: Measure; line: string; component: string; part: string; amount: number }

/** Each machine's speed in pieces and in units: the middle one of its last ten worked days, each measure on the days it made
 *  something in it. A unit is a line's own (a panel's case is no fin), so units are asked for by line; with none, the line it
 *  made units of on the most days. `target` stands in where no paper gives the pieces. */
export function speedsOf(rows: readonly MadeRow[], target: (machine: string) => number | null = () => null): (machine: string, line?: string) => Record<Measure, Speed | null> {
  const by = new Map<string, Map<string, number>>(), lines = [...new Set(rows.map((r) => r.line))];
  for (const r of rows) {
    if (r.amount <= 0) continue;
    const k = `${lc(machineName(r.machine))}|${r.unit === "pcs" ? "pcs" : r.line}`, days = by.get(k) ?? new Map<string, number>();
    days.set(r.day, (days.get(r.day) ?? 0) + r.amount);
    by.set(k, days);
  }
  const speed = (machine: string, of: string): Speed | null => {
    const days = [...(by.get(`${lc(machineName(machine))}|${of}`) ?? [])].sort((a, b) => b[0].localeCompare(a[0])).slice(0, USUAL.days).map(([, n]) => n), own = of === "pcs" ? target(machine) : null;
    if (days.length < USUAL.least && own) return { perDay: own, days: days.length, byTarget: true };
    const mid = medianOf(days);
    return mid ? { perDay: mid, days: days.length, byTarget: false } : null;
  };
  const most = (machine: string) => lines.map((l) => speed(machine, l)).reduce((a, b) => (b && (!a || b.days > a.days) ? b : a), null);
  return (machine, line) => ({ pcs: speed(machine, "pcs"), units: line === undefined ? most(machine) : speed(machine, line) });
}

// ---------- which machine (R044) ----------

/** A machine that made under this share of a part's pieces is not one that makes it. */
const MAKES = 0.1;
/** The machines that may take a part: those its route names that are in use, narrowed to the ones that did make it. A part
 *  none of them made yet goes by who made its component, and with none of that either it may go to any. */
export function makersOf(rows: readonly MadeRow[]): (at: { line: string; component: string; part: string }, route: readonly string[]) => string[] {
  const made = new Map<string, Map<string, number>>();
  for (const r of rows) for (const part of [r.part, null]) {
    const k = JSON.stringify([r.line, lc(r.component), part]), on = made.get(k) ?? new Map<string, number>(), m = lc(machineName(r.machine));
    on.set(m, (on.get(m) ?? 0) + r.amount);
    made.set(k, on);
  }
  return (at, route) => {
    for (const part of [at.part, null]) {
      const on = made.get(JSON.stringify([at.line, lc(at.component), part])), of = (m: string) => on?.get(lc(machineName(m))) ?? 0, all = route.reduce((n, m) => n + of(m), 0);
      const did = route.filter((m) => of(m) > 0 && of(m) >= all * MAKES);
      if (did.length) return did;
    }
    return [...route];
  };
}
/** The machines in use that a route's words name ("Bodor 1 (B4-09)" is also "Bodor 1" or "B4-09"). */
export function routeMachines(words: readonly string[], machines: readonly string[]): string[] {
  const named = new Set(words.flatMap(machineKeys));
  return machines.filter((m) => machineKeys(m).some((k) => named.has(k)));
}

// ---------- the turn (R045) ----------

/** Urgent first, then the latest, then the nearest due day, then what has begun, then the plan's own order. */
export const byProposal = (a: Work, b: Work): number =>
  Number(b.urgent) - Number(a.urgent) || (b.daysLate ?? 0) - (a.daysLate ?? 0) || (a.due ?? "9").localeCompare(b.due ?? "9") || Number(b.begun) - Number(a.begun) || a.rank - b.rank || a.key.localeCompare(b.key);

// ---------- the days ----------

export interface PlanInput {
  /** The working days shown, the first first. */ days: readonly string[];
  resources: readonly Resource[]; works: readonly Work[];
  /** The machines a part may go to, of its route or `among` those given; for a station's work, that station. */ mayOf: (w: Work, part: WorkPart, among?: readonly string[]) => string[];
  /** Every machine on the part's route, for one moved there by hand. */ routeOf: (w: Work, part: WorkPart) => string[];
  speedOf: (resource: Resource, w: Work) => Speed | null;
  /** A machine's speeds, for its head. */ speeds: (resource: Resource) => Record<Measure, Speed | null>;
  /** What was put in order by hand, by machine. */ placed: ReadonlyMap<string, readonly Placed[]>;
  /** The approved days, by machine and day. */ approved: ReadonlyMap<string, readonly ApprovedJob[]>;
  /** Approved for a day before those shown whose papers are not in: taken as made, so that no machine is given it twice. */ awaited?: readonly ApprovedJob[];
}
export const approvedKey = (resource: string, day: string): string => `${resource}|${day}`;

interface Draft { resource: string; work: Work; parts: WorkPart[]; byHand: boolean }
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

export function machinePlanOf(p: PlanInput): MachinePlan {
  const at = new Map(p.resources.map((r) => [r.key, r])), works = new Map(p.works.map((w) => [w.key, w]));
  const order = new Map(p.resources.map((r, i) => [r.key, i]));

  // what the approved days will make comes off what is left to plan, part by part in the order they stand
  const left = new Map(p.works.map((w) => [w.key, new Map(w.parts.map((x) => [x.key, x.left]))]));
  const take = (j: ApprovedJob) => {
    const of = left.get(j.work);
    // just the parts it was approved with: what was made of them since is no more of the other parts
    if (j.each) { for (const [key, n] of j.each) if (of?.has(key)) of.set(key, Math.max(0, of.get(key)! - n)); return; }
    let n = j.amount;
    const own = new Set(partKeys(j.parts));
    for (const key of of ? [...of.keys()].filter((x) => !own.size || own.has(x)) : []) { const has = of!.get(key) ?? 0, got = Math.min(has, n); of!.set(key, has - got); n -= got; }
  };
  p.awaited?.forEach(take);
  // a day is approved for every machine, one that was given nothing on it too
  const shut = p.days.map((d) => [...p.approved.keys()].some((k) => k.endsWith(`|${d}`)));
  const fixed = new Map<string, number[]>(), frozen = new Map<string, boolean[]>();
  for (const r of p.resources) {
    frozen.set(r.key, shut);
    p.days.forEach((d, i) => { for (const j of p.approved.get(approvedKey(r.key, d)) ?? []) {
      const k = `${r.key}\n${j.work}`, days = fixed.get(k) ?? p.days.map(() => 0);
      days[i] += j.amount; fixed.set(k, days);
      take(j);
    } });
  }
  const rest = (w: Work, parts: readonly WorkPart[]) => parts.map((x) => ({ ...x, left: left.get(w.key)!.get(x.key) ?? 0 }));

  const runs = (m: string) => at.has(m) && !at.get(m)!.stopped, elsewhere = (w: Work, x: WorkPart) => p.routeOf(w, x).filter(runs);

  // 1. what a person placed stays where it was put, as long as the work and the machine are there; while that machine stands
  //    still its work goes on another one, and comes back to its place when it runs
  const drafts: Draft[] = [], taken = new Map<string, Set<string>>(), nowhere: MachinePlan["nowhere"] = [];
  for (const r of p.resources) for (const pl of p.placed.get(r.key) ?? []) {
    const w = works.get(pl.work), own = new Set(partKeys(pl.parts)), gone = taken.get(pl.work) ?? new Set<string>();
    const parts = w?.parts.filter((x) => (!pl.parts || own.has(x.key)) && !gone.has(x.key) && p.routeOf(w, x).includes(r.key) && !(r.stopped && elsewhere(w, x).length)) ?? [];
    if (!w || !parts.length) continue;
    for (const x of parts) gone.add(x.key);
    taken.set(pl.work, gone);
    drafts.push({ resource: r.key, work: w, parts, byHand: true });
  }
  // 2. the rest in the order proposed, each to the machine that is free first; what stands still gets nothing by itself
  const clock = new Map<string, number>(), speed = (r: string, w: Work) => p.speedOf(at.get(r)!, w);
  const lane = (r: string, w: Work) => (at.get(r)!.kind === "station" ? `${r}\n${w.component}` : r);
  const takes = (r: string, w: Work, parts: readonly WorkPart[]) => { const v = speed(r, w); return v ? sum(rest(w, parts).map((x) => x.left)) / v.perDay : 0; };
  const put = (d: Draft) => { const k = lane(d.resource, d.work); clock.set(k, (clock.get(k) ?? 0) + takes(d.resource, d.work, d.parts)); };
  drafts.forEach(put);
  for (const w of [...p.works].sort(byProposal)) {
    const free = w.parts.filter((x) => !taken.get(w.key)?.has(x.key)), groups = new Map<string, { may: string[]; parts: WorkPart[] }>();
    for (const x of free) {
      // the machines that made it; where all of them stand still, any other of its route
      const made = p.mayOf(w, x).filter((m) => at.has(m)), on = made.filter(runs), rest = on.length ? [] : elsewhere(w, x), known = rest.length ? p.mayOf(w, x, rest).filter((m) => rest.includes(m)) : [], other = on.length ? on : known.length ? known : rest, may = other.length ? other : made, k = may.join("\n"), g = groups.get(k);
      if (g) g.parts.push(x); else groups.set(k, { may, parts: [x] });
    }
    // a component stays together where it can: the parts with the fewest machines first, the others join them
    const on = new Set(drafts.filter((d) => d.work.key === w.key).map((d) => d.resource));
    for (const { may, parts } of [...groups.values()].sort((a, b) => a.may.length - b.may.length)) {
      if (!may.length) { nowhere.push({ work: { ...w, parts }, why: "No machine in use is on its route" }); continue; }
      const known = may.filter((m) => speed(m, w)), able = known.length ? known : may, near = able.filter((m) => on.has(m)), pool = near.length ? near : able;
      const best = [...pool].sort((a, b) => (clock.get(lane(a, w)) ?? 0) + takes(a, w, parts) - (clock.get(lane(b, w)) ?? 0) - takes(b, w, parts) || order.get(a)! - order.get(b)!)[0];
      const same = drafts.find((d) => d.resource === best && d.work.key === w.key), d: Draft = { resource: best, work: w, parts, byHand: false };
      put(d); on.add(best);
      if (same) same.parts.push(...parts); else drafts.push(d);
    }
  }

  // 3. the days: each machine works its queue at its speed, past the days that are approved
  const resources = p.resources.map((r): ResourcePlan => {
    // what is left of a job a day of which is approved is finished before another one starts, but for those a person put first
    const begunOn = (d: Draft) => { const i = (fixed.get(`${r.key}\n${d.work.key}`) ?? []).findIndex((n) => n > 0); return i < 0 ? p.days.length : i; };
    const mine = drafts.filter((d) => d.resource === r.key).sort((a, b) => Number(b.byHand) - Number(a.byHand) || (a.byHand ? 0 : begunOn(a) - begunOn(b))), open = p.days.map((_, i) => i).filter((i) => !frozen.get(r.key)![i]), time = new Map<string, number>(), seen = new Set<string>();
    const speeds = p.speeds(r), load = p.days.map(() => 0);
    let known = 0, noDays = 0;
    const jobs = mine.map((d): Job => {
      const w = d.work, parts = rest(w, d.parts), todo = sum(parts.map((x) => x.left)), v = r.stopped ? null : p.speedOf(r, w), k = `${r.key}\n${w.key}`, kept = fixed.get(k) ?? p.days.map(() => 0), days = [...kept];
      seen.add(k);
      let done = 0;
      if (todo > 0) { if (v) known++; else noDays++; }
      if (v && todo > 0) {
        const l = lane(r.key, w), t0 = time.get(l) ?? 0;
        open.forEach((i, n) => { const upTo = Math.min(todo, Math.floor(Math.max(0, n + 1 - t0) * v.perDay + DUST)), now = Math.max(0, upTo - done); days[i] += now; done += now; });
        time.set(l, t0 + todo / v.perDay);
      }
      days.forEach((n, i) => { if (v) load[i] += n / v.perDay; });
      // the parts of what is approved and, behind them, of what is left beside it
      const was = [...new Set(p.days.flatMap((day) => (p.approved.get(approvedKey(r.key, day)) ?? []).filter((a) => a.work === w.key && a.partNames).map((a) => a.partNames)))];
      return jobOf(r.key, w, d, parts, was, { days, later: todo - done, amount: todo + sum(kept), noSpeed: !v, fixed: frozen.get(r.key)!, may: [...new Set(d.parts.flatMap((x) => p.routeOf(w, x)))].filter((m) => at.has(m)) });
    });
    // an approved job whose work is finished since still stands on its day
    for (const [i, day] of p.days.entries()) for (const a of p.approved.get(approvedKey(r.key, day)) ?? []) {
      const k = `${r.key}\n${a.work}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const w = works.get(a.work), days = fixed.get(k)!;
      jobs.unshift({ key: `${r.key}|${a.work}`, resource: r.key, work: a.work, line: a.line, mo: a.mo, month: w?.month ?? a.work.split("|")[2] ?? "", bom: a.bom, component: a.component, stage: a.stage, unit: a.unit, parts: a.parts, partNames: a.partNames, units: w?.units ?? 0, coming: w?.coming ?? 0, amount: sum(days), daysLate: w?.daysLate ?? null, due: w?.due ?? null, urgent: w?.urgent ?? false, byHand: false, days, later: 0, fixed: frozen.get(r.key)!, may: [r.key], noSpeed: false, leftParts: [] });
      const v = speeds[a.unit];
      if (v) days.forEach((n, at) => { if (at >= i) load[at] += n / v.perDay; });
    }
    // what is approved stands first, in the order of its days: nothing that came later goes before it
    const first = (j: Job) => { const i = j.days.findIndex((n, d) => n > 0 && j.fixed[d]); return i < 0 ? p.days.length : i; };
    jobs.splice(0, jobs.length, ...jobs.filter((j) => j.amount > 0).sort((a, b) => first(a) - first(b)));
    // a station works its components side by side, so its day is full when each one whose pace is known is
    const lanes = [...time.values()], beside = Math.max(1, new Set(jobs.filter((j) => !j.noSpeed).map((j) => j.component)).size);
    return { ...r, speed: speeds, jobs, load: load.map((x) => (r.kind === "station" ? x / beside : x)), daysToClear: r.stopped || (noDays && !known) ? null : Math.max(0, ...lanes) + frozen.get(r.key)!.filter(Boolean).length, noDays, byHand: jobs.filter((j) => j.byHand).length };
  });
  return { days: [...p.days], resources, nowhere };
}

const namesOf = (parts: readonly WorkPart[]) => parts.filter((x) => x.name).map((x) => `${x.name} ${x.left}`).join(", ");
/** The parts a day makes of a job: its parts one after the other, from where the days before it stopped. */
function partsOfDay(j: Job, i: number): WorkPart[] {
  let skip = sum(j.days.filter((_, n) => n < i && !j.fixed[n])), n = j.days[i];
  return j.leftParts.flatMap((x) => { const gone = Math.min(skip, x.left), now = Math.min(n, x.left - gone); skip -= gone; n -= now; return now > 0 ? [{ ...x, left: now }] : []; });
}

function jobOf(resource: string, w: Work, d: Draft, parts: readonly WorkPart[], approved: readonly string[], more: Pick<Job, "days" | "later" | "amount" | "noSpeed" | "fixed" | "may">): Job {
  const turn = new Map(w.parts.map((x, i) => [x.key, i])), leftParts = parts.filter((x) => x.left > 0).sort((a, b) => turn.get(a.key)! - turn.get(b.key)!), whole = d.parts.length === w.parts.length;
  return {
    key: `${resource}|${w.key}`, resource, work: w.key, line: w.line, mo: w.mo, month: w.month, bom: w.bom, component: w.component, stage: w.stage, unit: w.unit,
    parts: whole ? "" : partsText(d.parts.map((x) => x.key)), partNames: [...approved, namesOf(leftParts)].filter(Boolean).join("; then "), leftParts, units: w.units, coming: w.coming,
    daysLate: w.daysLate, due: w.due, urgent: w.urgent, byHand: d.byHand, ...more,
  };
}

/** What of an approved job its papers have not shown yet: what was made comes off its parts in their turn. */
export function stillOf<J extends ApprovedJob>(j: J, made: number): J {
  let gone = made;
  return { ...j, amount: Math.max(0, j.amount - made), ...(j.each && { each: j.each.map(([key, n]): [string, number] => { const off = Math.min(gone, n); gone -= off; return [key, n - off]; }) }) };
}

/** What approving a day keeps, by machine: its jobs as they stand on that day, those with nothing on it left out. */
export function dayJobs(plan: MachinePlan, day: string): { resource: string; jobs: ApprovedJob[] }[] {
  const i = plan.days.indexOf(day);
  return i < 0 ? [] : plan.resources.flatMap((r) => {
    const jobs = r.jobs.filter((j) => j.days[i] > 0).map((j): ApprovedJob => { const parts = partsOfDay(j, i); return { work: j.work, line: j.line, mo: j.mo, bom: j.bom, component: j.component, stage: j.stage, parts: partsText(parts.map((x) => x.key)), partNames: namesOf(parts), amount: j.days[i], unit: j.unit, each: parts.map((x) => [x.key, x.left]) }; });
    return jobs.length ? [{ resource: r.key, jobs }] : [];
  });
}

// ---------- how a day went (R047) ----------

/** What the papers of a day wrote on a machine or a station, by what it was made for. */
export interface DayMade { resource: string; line: string; bom: string; component: string; stage: string; unit: Measure; amount: number; what: string }
/** An approved day beside its papers: what a machine made of a BoM's component goes to its jobs of it in their turn, each up
 *  to what it was given and the last one the rest; what it made of anything else stands beside them. */
export function outcomeOf(planned: readonly { resource: string; jobs: readonly ApprovedJob[] }[], made: readonly DayMade[]): { jobs: JobOutcome[]; beside: { resource: string; what: string; amount: number; unit: Measure }[] } {
  const id = (x: { line: string; bom: string; component: string; stage: string; unit: Measure }, resource: string) => [lc(resource), x.line, lc(x.bom), lc(x.component), lc(x.stage), x.unit].join("|");
  const got = new Map<string, number>(), rest = new Map<string, { resource: string; what: string; amount: number; unit: Measure }>(), jobs: JobOutcome[] = [], asked = new Map<string, number>();
  for (const p of planned) for (const j of p.jobs) asked.set(id(j, p.resource), (asked.get(id(j, p.resource)) ?? 0) + 1);
  for (const m of made) {
    const k = id(m, m.resource);
    if (asked.has(k)) { got.set(k, (got.get(k) ?? 0) + m.amount); continue; }
    const b = `${lc(m.resource)}|${m.what}|${m.unit}`, was = rest.get(b);
    if (was) was.amount += m.amount; else rest.set(b, { resource: m.resource, what: m.what, amount: m.amount, unit: m.unit });
  }
  for (const p of planned) for (const j of p.jobs) {
    const k = id(j, p.resource), n = asked.get(k)!, has = got.get(k) ?? 0, take = n === 1 ? has : Math.min(has, j.amount);
    asked.set(k, n - 1); got.set(k, has - take);
    jobs.push({ ...j, resource: p.resource, made: take, waits: false });
  }
  return { jobs, beside: [...rest.values()].filter((x) => x.amount > 0).sort((a, b) => a.resource.localeCompare(b.resource) || b.amount - a.amount) };
}
