// The planner's page bar, drawn in this app's top bar (spec #103, #107).
// Inside the frame at /planner the planner shows no bar of its own: each of
// its pages tells this page what its bar holds — buttons, choices (a switch,
// tabs, a select) and status pills — as plain data (Planning- web/lib/pageBar),
// and this app draws that with its own components (components/PlannerBar) and
// sends a press back by the item's id. Pure: what a message may hold. Only
// text and names from short lists pass — never markup, never an address — so
// nothing a frame says can draw more than a control. This app answers each bar
// with how many items it draws: the planner shows in its frame a bar this app
// does not draw whole, so no control is ever lost between the two.

const PLANNER_BAR_MESSAGE = "planning:bar";
const PLANNER_BAR_PRESS = "planning:bar-press";
/** This app's answer to a bar it was told (plannerBarHeard): a frame that hears none, or that fewer items are drawn
 *  than it told, shows its bar itself. */
const PLANNER_BAR_HEARD = "planning:bar-heard";
/** This app asking the frame for its bar: it started listening after the frame first told it. */
export const PLANNER_BAR_ASK = "planning:bar-ask";

const PLANNER_BUTTON_TONES = ["primary", "secondary", "ghost", "danger"] as const;
const PLANNER_PILL_TONES = ["ok", "warn", "bad", "info", "muted", "brand"] as const;
const PLANNER_CHOICE_LOOKS = ["seg", "tabs", "select"] as const;
type PlannerButtonTone = (typeof PLANNER_BUTTON_TONES)[number];
export type PlannerPillTone = (typeof PLANNER_PILL_TONES)[number];
type PlannerChoiceLook = (typeof PLANNER_CHOICE_LOOKS)[number];

export interface PlannerBarOption { value: string; label: string; icon?: string; count?: string }
interface Placed { id: string; label: string; /** After the bar's gap, with its actions. */ end: boolean }
export type PlannerBarItem =
  | (Placed & { kind: "search"; value: string })
  | (Placed & { kind: "button"; tone: PlannerButtonTone; icon?: string; /** A status that is pressed (a plan's release badge): drawn as its pill. */ status?: PlannerPillTone;
      /** Drawn as its icon alone: the label is for a screen reader and the tooltip. */ compact: boolean; disabled: boolean; busy: boolean; title?: string })
  | (Placed & { kind: "choice"; look: PlannerChoiceLook; value: string; options: PlannerBarOption[] })
  | (Placed & { kind: "text"; tone: PlannerPillTone; icon?: string; busy: boolean; title?: string });

const MAX_ITEMS = 24;
const MAX_OPTIONS = 400;
const MAX_TEXT = 120;
const MAX_ID = 160;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = MAX_TEXT): string | null => (typeof v === "string" && v.length <= max ? v : null);
/** Text that is shown: a longer one is cut, not refused (the control it names stays). */
const shown = (v: unknown, max = MAX_TEXT): string | null => (typeof v !== "string" ? null : v.length <= max ? v : `${v.slice(0, max - 1)}…`);
/** An icon's name as lucide spells it ("refresh-cw"): letters, digits and dashes only. */
const iconName = (v: unknown): string | undefined => (typeof v === "string" && /^[a-z0-9-]{1,40}$/.test(v) ? v : undefined);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => (list as readonly unknown[]).includes(v) ? (v as T) : null;

function option(v: unknown): PlannerBarOption | null {
  if (!isRecord(v)) return null;
  const value = str(v.value), label = shown(v.label);
  if (value === null || label === null) return null;
  const count = str(v.count, 8), icon = iconName(v.icon);
  return { value, label, ...(icon ? { icon } : {}), ...(count ? { count } : {}) };
}

function item(v: unknown): PlannerBarItem | null {
  if (!isRecord(v)) return null;
  const id = str(v.id, MAX_ID), label = shown(v.label);
  if (!id || label === null) return null;
  const placed: Placed = { id, label, end: v.end === true };
  const title = shown(v.title, 300) || undefined;
  if (v.kind === "button") {
    const tone = oneOf(PLANNER_BUTTON_TONES, v.tone);
    if (!tone || !label) return null;
    return { ...placed, kind: "button", tone, icon: iconName(v.icon), status: oneOf(PLANNER_PILL_TONES, v.status) ?? undefined,
      compact: v.compact === true, disabled: v.disabled === true, busy: v.busy === true, title };
  }
  if (v.kind === "search") {
    const value = str(v.value, 256);
    return label && value !== null ? { ...placed, kind: "search", value } : null;
  }
  if (v.kind === "choice") {
    const look = oneOf(PLANNER_CHOICE_LOOKS, v.look), value = str(v.value);
    if (!look || value === null || !Array.isArray(v.options) || v.options.length === 0 || v.options.length > MAX_OPTIONS) return null;
    const options = v.options.map(option);
    if (options.some((o) => o === null)) return null;
    return { ...placed, kind: "choice", look, value, options: options as PlannerBarOption[] };
  }
  if (v.kind === "text") {
    const tone = oneOf(PLANNER_PILL_TONES, v.tone);
    if (!tone || !label) return null;
    return { ...placed, kind: "text", tone, icon: iconName(v.icon), busy: v.busy === true, title };
  }
  return null;
}

/** A bar as the frame tells it: its items, whether a dialog is open in the frame (the bar drawn here is not pressed
 *  meanwhile) and the number the frame gave this bar (the answer carries it back). */
export interface PlannerBar { items: PlannerBarItem[]; locked: boolean; n?: number }

/** The bar a message from the frame names — null for anything that is not one
 *  (another message, a malformed one: nothing is drawn of it). An item this
 *  app does not know is left out; two of one id keep the first. */
export function parsePlannerBar(data: unknown): PlannerBar | null {
  if (!isRecord(data) || data.type !== PLANNER_BAR_MESSAGE || !Array.isArray(data.items) || data.items.length > MAX_ITEMS) return null;
  const seen = new Set<string>();
  const items = data.items.map(item).filter((i): i is PlannerBarItem => i !== null && !seen.has(i.id) && !!seen.add(i.id));
  return { items, locked: data.locked === true, ...(typeof data.n === "number" ? { n: data.n } : {}) };
}

/** This app's answer to a bar: the bar's number and how many of its items are drawn here. */
export function plannerBarHeard(bar: PlannerBar): { type: typeof PLANNER_BAR_HEARD; drawn: number; n?: number } {
  return { type: PLANNER_BAR_HEARD, drawn: bar.items.length, ...(bar.n === undefined ? {} : { n: bar.n }) };
}

/** The bar after a pick this app just sent: the choice shows it at once, the frame's next bar says what came of it. */
export function withPick(items: PlannerBarItem[], id: string, value: string): PlannerBarItem[] {
  return items.map((i) => (i.id === id && (i.kind === "search" || (i.kind === "choice" && i.options.some((o) => o.value === value))) ? { ...i, value } : i));
}

/** The press this app sends back: the item, and the option picked of a choice. */
export function plannerBarPress(id: string, value?: string): { type: typeof PLANNER_BAR_PRESS; id: string; value?: string } {
  return { type: PLANNER_BAR_PRESS, id, ...(value === undefined ? {} : { value }) };
}

/** Whether a message is the frame's own: from the frame's window, on this app's origin. */
export function fromPlannerFrame(source: unknown, origin: string, frameWindow: unknown, ownOrigin: string): boolean {
  return !!frameWindow && source === frameWindow && origin === ownOrigin;
}
