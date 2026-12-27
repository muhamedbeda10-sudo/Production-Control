import "server-only";
import { randomUUID } from "node:crypto";
import { MACRO_LIMITS, MACRO_PAGES, allReady, checkMacro, isPageStep, stepSays, type Macro } from "@/lib/domain/macros";
import { keepMacro, macrosOf, removeMacro } from "@/lib/server/macros";
import { proposeTool } from "../actions";
import { guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// The macros of the round menu by words (#1367): read, made, changed and removed on this account, through the same writes
// the menu itself uses.

export const getMacros: ReadTool<Record<string, never>> = {
  kind: "read", name: "get_macros", title: "Reading the macros", access: "macros.keep",
  description: "This account's macros of the round menu (`own`: id, name, steps), the ready ones (`ready`) and the pages a step may open with their views (`pages`). A step { do: \"open\", label, to, when?, file? } opens a page of the app as its address sets it up (`to`, with no day in it for the newest day); when = { back: n } so many recorded days before the newest, { from, to } a period in days before the newest, or { month: true } the month so far; file true takes the Excel file of a report. Change one with propose_macro.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: guarded(async (_i, ctx) => json({ own: await macrosOf(ctx.user.id), ready: allReady(), pages: MACRO_PAGES }), "read the macros"),
};

interface MacroIn { remove: boolean; id: string | null; name: string | null; steps: unknown[] | null }
const words = (m: Macro | undefined) => (m ? `${m.name}: ${m.steps.map((s, i) => `${i + 1}. ${stepSays(s)}`).join("; ")}` : "none");
const macroCard: ActionDef<MacroIn> = {
  name: "propose_macro", title: "Keep a macro", access: "macros.keep", screens: [],
  description: "PROPOSE a macro of the round menu on this account: with no id a new one (name + steps); with an id (get_macros) another name, other steps (the whole list) or both; remove true takes it away. steps = JSON text, a list in the shape get_macros gives. A macro opens pages and takes report files: it saves and deletes no record. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.",
  schema: { type: "object", additionalProperties: false, required: ["id", "name", "steps"], properties: {
    id: { type: ["string", "null"], maxLength: 40, description: "The macro's id, or null for a new one." }, name: { type: ["string", "null"], maxLength: 60, description: `Its name, up to ${MACRO_LIMITS.name} letters; null keeps the one it has.` },
    steps: { type: ["string", "null"], maxLength: 12_000, description: "The steps as JSON text; null keeps those it has." }, remove: { type: "boolean", description: "true removes the macro." } } },
  parse(raw) {
    let steps: unknown = raw.steps ?? null;
    if (typeof steps === "string") try { steps = JSON.parse(steps); } catch { return "steps is not JSON"; }
    if (steps !== null && !Array.isArray(steps)) return "steps is a list";
    if (raw.remove === true && !raw.id) return "say which macro to remove by its id";
    return { remove: raw.remove === true, id: (raw.id as string | null) ?? null, name: (raw.name as string | null) ?? null, steps };
  },
  async prepare(i, ctx) {
    const own = await macrosOf(ctx.user.id), was = i.id ? own.find((m) => m.id === i.id) : undefined;
    if (i.id && !was) return "No macro of this account has that id: read get_macros.";
    let next: Macro | undefined;
    if (!i.remove) {
      const c = checkMacro({ id: was?.id ?? randomUUID(), name: i.name ?? was?.name, steps: i.steps ?? was?.steps });
      if (!c.ok) return c.error;
      next = c.value;
      // a kind of step the app does not know would stand in the macro and do nothing
      const strange = next.steps.find((s) => !isPageStep(s) && !was?.steps.some((x) => JSON.stringify(x) === JSON.stringify(s)));
      if (strange) return `The app has no step "${strange.do}".`;
      if (JSON.stringify(was) === JSON.stringify(next)) return `${next.name} is kept so already: nothing to change.`;
    }
    return {
      title: next ? `${was ? "Change" : "Make"} the macro ${next.name}` : `Remove the macro ${was!.name}`, summary: "In the round menu and in the search. It opens pages and takes files; it saves and deletes no record.",
      changes: [{ label: "Macro", before: words(was), after: words(next) }],
      risk: "low", snapshot: { was: was ? JSON.stringify(was) : "", next: next ? JSON.stringify(next) : "" },
    };
  },
  async execute(_i, by, snapshot) {
    const was = snapshot.was ? (JSON.parse(snapshot.was as string) as Macro) : null, next = snapshot.next ? (JSON.parse(snapshot.next as string) as Macro) : null;
    if (was && JSON.stringify((await macrosOf(by.id)).find((m) => m.id === was.id)) !== snapshot.was) return `${was.name} changed since the card was made: propose it again.`;
    if (next) await keepMacro(by.id, next); else await removeMacro(by.id, was!.id);
    return `${next ? `Kept the macro ${next.name}` : `Removed the macro ${was!.name}`} on ${by.name}'s account.`;
  },
};

export const MACRO_TOOLS = [getMacros, proposeTool(macroCard)] as const;
