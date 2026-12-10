"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { isCapPool, machineCapRefusal, parseMix, parseSimInput, readCapNumber, splitCodes, stepRefusal, type StepFields } from "@/lib/domain/capacity";
import { isShopLine } from "@/lib/domain/lines";
import { canSeeCapacity, getDailyView, runSimulation, todayISO, type SimView } from "@/lib/server/capacity";
import {
  deleteStepSchema, readDailySchema, readSimulationSchema, saveItemSchema, saveLabourSchema, saveMachineCapacitySchema, saveScenarioSchema,
  saveStepSchema, scenarioSchema,
} from "@/lib/schemas/capacity";
import type { z } from "zod";

// Capacity's actions (Planning → Capacity, spec #119). Reading — the day's
// mix and a simulation — needs the Capacity tab; changing the setup and
// saving a simulation need capacity.manage. Every row written is in Change
// history (the audit trigger on the capacity tables and Machine).

const KEY = "capacity.manage";
const PATH = "/capacity";

/** Reading Capacity needs its tab. */
async function seesCapacity() {
  if (!(await canSeeCapacity())) throw new UserError("Capacity is not open to this account.", "forbidden");
}

/** A simulation's inputs as Capacity reads them; refused with its sentence. */
function simInputOf(raw: unknown) {
  const input = parseSimInput(raw, todayISO());
  if (typeof input === "string") throw new UserError(input);
  return input;
}

// ---- reads ----

export const readDaily = action(readDailySchema, "signedIn", async ({ mix, kva }) => {
  await seesCapacity();
  const p = parseMix(mix, kva);
  if (typeof p === "string") throw new UserError(p);
  return getDailyView(p.mix, p.kva);
}, "read the day's capacity");

export const readSimulation = action(readSimulationSchema, "signedIn", async ({ sim }) => {
  await seesCapacity();
  return runSimulation(simInputOf(sim));
}, "run the simulation");

// ---- scenarios ----

export const saveScenario = action(saveScenarioSchema, { perm: KEY }, async ({ name, sim }, { user }) => {
  const { input: used, ...result } = await runSimulation(simInputOf(sim));
  await prisma.capScenario.create({ data: { name, input: JSON.parse(JSON.stringify(used)), result: JSON.parse(JSON.stringify(result)), createdBy: user.name ?? null } });
  revalidatePath(PATH);
}, "save the simulation");

/** A saved simulation as it was saved: its inputs and its result, to set beside a new run. */
export const readScenario = action(scenarioSchema, "signedIn", async ({ id }): Promise<SimView> => {
  await seesCapacity();
  const s = await prisma.capScenario.findUnique({ where: { id } });
  if (!s) throw new UserError("That simulation is gone.", "stale");
  return { ...(s.result as unknown as Omit<SimView, "input">), input: s.input as unknown as SimView["input"] };
}, "open the simulation");

export const deleteScenario = action(scenarioSchema, { perm: KEY }, async ({ id }) => {
  await prisma.capScenario.deleteMany({ where: { id } });
  revalidatePath(PATH);
}, "delete the simulation");

// ---- setup ----

export const saveMachineCapacity = action(saveMachineCapacitySchema, { perm: KEY }, async (fd) => {
  const f = {
    units: Number(fd.units),
    shiftsPerDay: Number(fd.shiftsPerDay),
    shiftHours: readCapNumber(fd.shiftHours, 0, 24) ?? NaN,
    otHours: readCapNumber(fd.otHours, 0, 24) ?? 0,
    availPct: readCapNumber(fd.availPct, 0, 100) ?? NaN,
  };
  const why = machineCapRefusal(f);
  if (why) throw new UserError(why);
  await prisma.machine.update({ where: { id: fd.id }, data: f });
  revalidatePath(PATH);
}, "save the machine");

export const saveLabour = action(saveLabourSchema, { perm: KEY }, async ({ pool, mhPerDay, note: typed }) => {
  if (!isCapPool(pool)) throw new UserError("Invalid labour pool.");
  const mh = readCapNumber(mhPerDay, 0, 5000);
  if (Number.isNaN(mh)) throw new UserError("Man-hours a day: a number from 0 to 5000, or blank to measure them.");
  const note = typed.slice(0, 300) || null;
  await prisma.capLabour.upsert({ where: { pool }, create: { pool, mhPerDay: mh, note }, update: { mhPerDay: mh, note } });
  revalidatePath(PATH);
}, "save the labour pool");

/** An item's name, target and use; with no id, a new item of a line under its own code. */
export const saveItem = action(saveItemSchema, { perm: KEY }, async (fd) => {
  const target = readCapNumber(fd.targetPerDay, 0, 100000);
  if (target === null || Number.isNaN(target)) throw new UserError("Target a day: a number from 0.");
  const name = fd.name.slice(0, 120);
  if (!name) throw new UserError("Enter the item's name.");
  // a ticked "In use" sends "true" before its hidden "false"; a form without it keeps the item in use
  const data = { targetPerDay: target, name, active: fd.active !== "false" };
  if (fd.id) {
    await prisma.capItem.update({ where: { id: fd.id }, data });
  } else {
    const { line } = fd;
    const code = fd.code.toUpperCase().slice(0, 20);
    if (!isShopLine(line)) throw new UserError("Choose the item's line.");
    if (!/^[A-Z0-9][A-Z0-9-]*$/.test(code)) throw new UserError("The code: letters, digits and dashes.");
    const last = await prisma.capItem.aggregate({ where: { line }, _max: { sortOrder: true } });
    await prisma.capItem.create({ data: { ...data, line, code, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
  }
  revalidatePath(PATH);
}, "save the item");

/** A step's fields off its form — NaN where a number is not one. */
function stepFields(fd: z.output<typeof saveStepSchema>): StepFields {
  const num = (v: string) => readCapNumber(v, 0, 100000);
  const wc = fd.workCenterId;
  return {
    seq: Number(fd.seq),
    workCenterId: wc,
    machineCodes: wc ? splitCodes(fd.machineCodes).join(",") : "",
    labourPool: fd.labourPool,
    kvaFrom: num(fd.kvaFrom),
    fgCode: fd.fgCode || null,
    setupMin: num(fd.setupMin) ?? 0,
    loadMin: num(fd.loadMin),
    runMin: num(fd.runMin),
    finishMin: num(fd.finishMin),
    ratePerDay: num(fd.ratePerDay),
    operators: Number(fd.operators || 0),
    helpers: Number(fd.helpers || 0),
    manMin: num(fd.manMin),
    confidence: fd.confidence,
    source: fd.source.slice(0, 300),
  };
}

export const saveStep = action(saveStepSchema, { perm: KEY }, async (fd) => {
  const f = stepFields(fd);
  const why = stepRefusal(f);
  if (why) throw new UserError(why);
  const data = { ...f, note: fd.note.slice(0, 500) || null, active: fd.active !== "false" };
  if (fd.id) await prisma.capStep.update({ where: { id: fd.id }, data });
  else if (fd.itemId) await prisma.capStep.create({ data: { ...data, itemId: fd.itemId } });
  else throw new UserError("Invalid item.");
  revalidatePath(PATH);
}, "save the step");

export const deleteStep = action(deleteStepSchema, { perm: KEY }, async ({ id }) => {
  await prisma.capStep.deleteMany({ where: { id } });
  revalidatePath(PATH);
}, "delete the step");
