// What a question to the assistant costs, and how much of the month's limit is left (ADR 0142). Dollars for a million
// tokens as the provider's page had them on 27 December 2026; a model that is not here is never asked.

export interface Used { read: number; written: number; kept: number; again: number }
/** `kept` = put into the provider's memory for the next step, `again` = read out of it. */
const PRICES: Readonly<Record<string, Used>> = {
  "claude-sonnet-5-6": { read: 2, written: 10, kept: 2.5, again: 0.1 },
  // up to 100,000 tokens a prompt, which a talk here never reaches (TALK_MOST in the asker)
  "claude-haiku-5-5": { read: 0.1, written: 0.5, kept: 0.125, again: 0.01 },
};

export const ASSISTANT_MODEL = "claude-sonnet-5-6";
export type Effort = "low" | "medium" | "high";
export const ASSISTANT_EFFORT: Effort = "medium";
/** A model as people call it: claude-sonnet-5-6 is Claude Sonnet 5.6. */
export const modelName = (id: string): string => { const [, family, ...of] = id.split("-"); return family ? `Claude ${family.charAt(0).toUpperCase()}${family.slice(1)} ${of.filter((x) => x.length < 3).join(".")}`.trim() : id; };
/** The month's limit until the owner sets another, and the most he can set: the provider's own lock stands at 60. */
export const MONTH_MOST = 50, MONTH_CEILING = 60;
/** Dollars one question may cost: at the first it answers with what it has, at the second it ends without an answer. */
export const ONE_MOST = 0.6, ONE_END = 1;
/** Beside it, for each file of the question: a shift's papers are read row by row (#1419). */
export const FILE_MOST = 0.05;
/** The share of the month's limit from which Setup and the panel say that it is near. */
const NEAR = 0.8;

export const priced = (model: string): boolean => Object.hasOwn(PRICES, model);

export function costOf(model: string, u: Used): number {
  const p = Object.hasOwn(PRICES, model) ? PRICES[model] : null;
  if (!p) throw new Error(`no price is known of the model "${model}"`);
  return (u.read * p.read + u.written * p.written + u.kept * p.kept + u.again * p.again) / 1_000_000;
}

export type MonthState = "open" | "near" | "reached";
export const monthState = (spent: number, most: number): MonthState => (spent >= most ? "reached" : spent >= most * NEAR ? "near" : "open");
