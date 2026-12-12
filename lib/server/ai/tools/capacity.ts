import "server-only";
import { parseISODate } from "@/lib/domain/dates";
import { getDailyView, runSimulation } from "@/lib/server/capacity";
import { MAX_SIM_DAYS, parseMix, parseSimInput } from "@/lib/domain/capacity";
import { PRODUCT_LINES, SHOP_LINES } from "@/lib/domain/lines";
import type { ReadTool } from "./types";
import { guarded, json } from "./result";

// The capacity planner (Planning → Capacity, lib/server/capacity.ts) for the
// assistant: what each stage can make a day against the daily targets, and
// open orders (and what-if orders) loaded on the plant over N working days.
// Both lines. Reads only: a simulation here is not saved.

const TABS = ["capacity"] as const;
const LINK = [{ label: "Capacity", href: "/capacity" }];
/** An item's line: the setup's two shops (the box shop "LV" makes the panels and the meter boxes). */
const LINE = { type: "string", enum: [...SHOP_LINES], description: "TR the transformers' shop; LV the box shop (LV panels and meter boxes)" } as const;
/** The order lines a simulation loads (ADR 0026). */
const ORDER_LINE = { type: "string", enum: [...PRODUCT_LINES] } as const;
const ITEM = {
  type: "object", additionalProperties: false, required: ["line", "code", "qty"],
  properties: {
    line: LINE,
    code: { type: "string", maxLength: 20, description: "The item: TX (a whole transformer: its CF, TC, TN, CB and SET steps), or one TR step CF, TC, TN, CB, SET (the set's assembly step); LV items as the Capacity screen names them (e.g. SMB, DMB, USS, BSS)." },
    qty: { type: "number", minimum: 0, maximum: 100000 },
    fg: { type: "string", maxLength: 60, description: "An LV finished good, when the item is one." },
  },
} as const;
type MixIn = { line: string; code: string; qty: number; fg?: string };

export const getCapacityDay: ReadTool<{ mix?: MixIn[]; kva?: number; day?: string }> = {
  kind: "read", cacheable: true, name: "get_capacity_day", title: "Reading the plant's daily capacity",
  tabs: TABS,
  description: "The plant's capacity for one day (both lines): each machine group's and labour pool's load against what it can do for the day's mix (by default each item's daily target as set on the Capacity screen — read them in the result's mix), the bottleneck (highest load / capacity), the expected output per item, complete units per line, and the setup's gaps (figures still a placeholder). Give mix to ask 'can we make X a day': the mix is the WHOLE day, items left out count as 0 — to add to the targets, read the targets first and send them with the change. kva = the transformers' size. Use for 'what is our bottleneck', 'can we make 40 TX a day', 'how much can painting do'. day = a recorded day: each department's man-hours are that day's attendance (people present × the shift + overtime, both shifts, as Shifts counts them) instead of its usual figure, so the load against them shows where the day's crews squeeze the plan (both shops: TR and the box shop LV + MB); `attendance` lists each pool's man-hours that day and, in usualKept, the pools that kept their usual figure (no paper that day, or one of its departments' papers not in yet, named). A department nobody came to has no hours: it is in result.noCapacity, not the bottleneck — say it first. Use for 'do we have enough people today', 'where does today's attendance squeeze us'.",
  schema: {
    type: "object", additionalProperties: false,
    properties: {
      mix: { type: "array", maxItems: 100, items: ITEM, description: "The day's mix; omitted = the daily targets." },
      kva: { type: "number", minimum: 0, maximum: 100000, description: "The transformers' kVA. Default: the most common open kVA." },
      day: { type: "string", format: "date", description: "A day (YYYY-MM-DD, not after today): its attendance's man-hours replace each department's usual figure." },
    },
  },
  run: guarded(async (input, ctx) => {
    const m = parseMix(input.mix ?? null, input.kva ?? null);
    if (typeof m === "string") return { ok: false, text: m };
    const day = input.day ?? null;
    if (day !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(day) || parseISODate(day) === null || day > ctx.todayISO)) return { ok: false, text: "day is a day not after today, YYYY-MM-DD." };
    const view = await getDailyView(m.mix, m.kva, day);
    if (day !== null && !view.attendance) return { ok: false, text: "The attendance could not be read; ask again without day for the usual figures." };
    return json(view, LINK);
  }, "read the capacity"),
};

export const simulateOrderLoad: ReadTool<Record<string, unknown>> = {
  kind: "read", cacheable: true, name: "simulate_order_load", title: "Loading the orders on the plant",
  tabs: TABS,
  description: `Load the open orders (not on hold; the important first, then the urgent, then the plan sheet's order) and any what-if orders on the plant from a day for N working days (Fridays off): each order's finish day, which are late (after their first due day) or past the horizon, each resource's load and days needed, and the bottleneck. All three lines. Use for 'when will these orders finish', 'can we take a new order of 50 TX by the 20th', 'what if this rush goes first'. Nothing is saved.`,
  schema: {
    type: "object", additionalProperties: false,
    properties: {
      lines: { type: "array", maxItems: 3, items: ORDER_LINE, description: "Which lines' open orders: TR transformers, LV panels, MB meter boxes. Default all three." },
      planWeek: { type: "string", maxLength: 20, description: "Only orders the plan puts in this week of their month, e.g. WEEK 2." },
      urgentOnly: { type: "boolean" },
      mos: { type: "array", maxItems: 500, items: { type: "string", maxLength: 40 }, description: "Only these MOs." },
      whatIf: { type: "array", maxItems: 50, items: { ...ITEM, properties: { ...ITEM.properties, kva: { type: "number", minimum: 0, maximum: 100000, description: "A transformer's kVA (TR)." } } }, description: "Orders that are not in the app yet (a new or rush order)." },
      whatIfFirst: { type: "boolean", description: "The what-if orders before the open ones (a rush). Default after." },
      startISO: { type: "string", format: "date", description: "The first day. Default today." },
      days: { type: "integer", minimum: 1, maximum: MAX_SIM_DAYS, description: "Working days to load. Default 6." },
    },
  },
  run: guarded(async (input, ctx) => {
    const sim = parseSimInput(input, ctx.todayISO);
    if (typeof sim === "string") return { ok: false, text: sim };
    // its input is what the assistant just sent: not echoed back
    return json({ ...(await runSimulation(sim)), input: undefined }, LINK);
  }, "load the orders"),
};

export const CAPACITY_TOOLS = [getCapacityDay, simulateOrderLoad] as const;
