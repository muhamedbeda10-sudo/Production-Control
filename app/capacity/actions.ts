"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requirePerm } from "@/lib/server/auth";
import { userMessage } from "@/lib/server/errors";
import {
  isCapPool, machineCapRefusal, parseMix, parseSimInput, readCapNumber, splitCodes, stepRefusal, type StepFields,
} from "@/lib/domain/capacity";
import { SHOP_LINES } from "@/lib/domain/lines";
import { canSeeCapacity, getDailyView, runSimulation, todayISO, type DailyView, type SimView } from "@/lib/server/capacity";

// Capacity's actions (Planning → Capacity, spec #119). Reading — the day's
// mix and a simulation — needs the Capacity tab; changing the setup and
// saving a simulation need capacity.manage. Every row written is in Change
// history (the audit trigger on the capacity tables and Machine).

export interface CapActionResult {
  ok: boolean;
  error?: string;
}

const KEY = "capacity.manage";
const PATH = "/capacity";

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const idOf = (fd: FormData, k = "id") => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : null;
};

// ---- reads ----

export async function readDaily(mix: unknown, kva: unknown): Promise<{ ok: true; view: DailyView } | { ok: false; error: string }> {
  if (!(await canSeeCapacity())) return { ok: false, error: "Capacity is not open to this account." };
  const p = parseMix(mix, kva);
  if (typeof p === "string") return { ok: false, error: p };
  return { ok: true, view: await getDailyView(p.mix, p.kva) };
}

export async function readSimulation(raw: unknown): Promise<{ ok: true; sim: SimView } | { ok: false; error: string }> {
  if (!(await canSeeCapacity())) return { ok: false, error: "Capacity is not open to this account." };
  const input = parseSimInput(raw, todayISO());
  if (typeof input === "string") return { ok: false, error: input };
  return { ok: true, sim: await runSimulation(input) };
}

// ---- scenarios ----

export async function saveScenario(name: string, raw: unknown): Promise<CapActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const n = String(name ?? "").trim().slice(0, 120);
  if (!n) return { ok: false, error: "Give the simulation a name." };
  const input = parseSimInput(raw, todayISO());
  if (typeof input === "string") return { ok: false, error: input };
  const sim = await runSimulation(input);
  const { input: used, ...result } = sim;
  try {
    await prisma.capScenario.create({ data: { name: n, input: JSON.parse(JSON.stringify(used)), result: JSON.parse(JSON.stringify(result)), createdBy: guard.user?.name ?? null } });
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the simulation") };
  }
  revalidatePath(PATH);
  return { ok: true };
}

/** A saved simulation as it was saved: its inputs and its result, to set beside a new run. */
export async function readScenario(id: number): Promise<{ ok: true; sim: SimView } | { ok: false; error: string }> {
  if (!(await canSeeCapacity())) return { ok: false, error: "Capacity is not open to this account." };
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Invalid simulation." };
  const s = await prisma.capScenario.findUnique({ where: { id } });
  if (!s) return { ok: false, error: "That simulation is gone." };
  return { ok: true, sim: { ...(s.result as unknown as Omit<SimView, "input">), input: s.input as unknown as SimView["input"] } };
}

export async function deleteScenario(id: number): Promise<CapActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Invalid simulation." };
  await prisma.capScenario.deleteMany({ where: { id } });
  revalidatePath(PATH);
  return { ok: true };
}

// ---- setup ----

export async function saveMachineCapacity(fd: FormData): Promise<CapActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  if (!id) return { ok: false, error: "Invalid machine." };
  const f = {
    units: Number(text(fd, "units")),
    shiftsPerDay: Number(text(fd, "shiftsPerDay")),
    shiftHours: readCapNumber(text(fd, "shiftHours"), 0, 24) ?? NaN,
    otHours: readCapNumber(text(fd, "otHours"), 0, 24) ?? 0,
    availPct: readCapNumber(text(fd, "availPct"), 0, 100) ?? NaN,
  };
  const why = machineCapRefusal(f);
  if (why) return { ok: false, error: why };
  try {
    await prisma.machine.update({ where: { id }, data: f });
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the machine") };
  }
  revalidatePath(PATH);
  return { ok: true };
}

export async function saveLabour(fd: FormData): Promise<CapActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const pool = text(fd, "pool");
  if (!isCapPool(pool)) return { ok: false, error: "Invalid labour pool." };
  const mh = readCapNumber(text(fd, "mhPerDay"), 0, 5000);
  if (Number.isNaN(mh)) return { ok: false, error: "Man-hours a day: a number from 0 to 5000, or blank to measure them." };
  const note = text(fd, "note").slice(0, 300) || null;
  try {
    await prisma.capLabour.upsert({ where: { pool }, create: { pool, mhPerDay: mh, note }, update: { mhPerDay: mh, note } });
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the labour pool") };
  }
  revalidatePath(PATH);
  return { ok: true };
}

/** An item's name, target and use; with no id, a new item of a line under its own code. */
export async function saveItem(fd: FormData): Promise<CapActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  const target = readCapNumber(text(fd, "targetPerDay"), 0, 100000);
  if (target === null || Number.isNaN(target)) return { ok: false, error: "Target a day: a number from 0." };
  const name = text(fd, "name").slice(0, 120);
  if (!name) return { ok: false, error: "Enter the item's name." };
  // a ticked "In use" sends "true" before its hidden "false"; a form without it keeps the item in use
  const data = { targetPerDay: target, name, active: text(fd, "active") !== "false" };
  try {
    if (id) await prisma.capItem.update({ where: { id }, data });
    else {
      const line = text(fd, "line");
      const code = text(fd, "code").toUpperCase().slice(0, 20);
      if (!(SHOP_LINES as readonly string[]).includes(line)) return { ok: false, error: "Choose the item's line." };
      if (!/^[A-Z0-9][A-Z0-9-]*$/.test(code)) return { ok: false, error: "The code: letters, digits and dashes." };
      const last = await prisma.capItem.aggregate({ where: { line }, _max: { sortOrder: true } });
      await prisma.capItem.create({ data: { ...data, line, code, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
    }
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the item") };
  }
  revalidatePath(PATH);
  return { ok: true };
}

/** A step's fields off its form — NaN where a number is not one. */
function stepFields(fd: FormData): StepFields {
  const num = (k: string) => readCapNumber(text(fd, k), 0, 100000);
  const wc = idOf(fd, "workCenterId");
  return {
    seq: Number(text(fd, "seq")),
    workCenterId: wc,
    machineCodes: wc ? splitCodes(text(fd, "machineCodes")).join(",") : "",
    labourPool: text(fd, "labourPool"),
    kvaFrom: num("kvaFrom"),
    fgCode: text(fd, "fgCode") || null,
    setupMin: num("setupMin") ?? 0,
    loadMin: num("loadMin"),
    runMin: num("runMin"),
    finishMin: num("finishMin"),
    ratePerDay: num("ratePerDay"),
    operators: Number(text(fd, "operators") || 0),
    helpers: Number(text(fd, "helpers") || 0),
    manMin: num("manMin"),
    confidence: text(fd, "confidence"),
    source: text(fd, "source").slice(0, 300),
  };
}

export async function saveStep(fd: FormData): Promise<CapActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  const itemId = idOf(fd, "itemId");
  const f = stepFields(fd);
  const why = stepRefusal(f);
  if (why) return { ok: false, error: why };
  const data = { ...f, note: text(fd, "note").slice(0, 500) || null, active: text(fd, "active") !== "false" };
  try {
    if (id) await prisma.capStep.update({ where: { id }, data });
    else if (itemId) await prisma.capStep.create({ data: { ...data, itemId } });
    else return { ok: false, error: "Invalid item." };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the step") };
  }
  revalidatePath(PATH);
  return { ok: true };
}

export async function deleteStep(id: number): Promise<CapActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Invalid step." };
  await prisma.capStep.deleteMany({ where: { id } });
  revalidatePath(PATH);
  return { ok: true };
}
