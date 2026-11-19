// The tiles in the middle of the assistant's head (components/AiWorkspace):
// which of them the plant shows, and in what order — the owner's call on AI
// assistant settings, kept as one short text on the Settings row
// (Settings.aiHeadTools: "new,chats,…"; null for the default). Chats always
// shows: it is the only way to an earlier chat in a docked window and on a
// phone, and the only button that brings the list back beside the chat. A
// person still sees only the ones open to them: the chat's for whoever has
// the chat, Automations with its key, AI settings for the owner.

/** Every tile, in the default order: start a chat and find one, then what the
 *  assistant keeps (reports, tables), how it works (playbook, automations),
 *  and last what is about the person and the settings. */
export const AI_HEAD_TOOLS = ["new", "chats", "reports", "stores", "playbook", "automations", "memory", "settings"] as const;
export type AiHeadTool = (typeof AI_HEAD_TOOLS)[number];

/** Each tile's name, its tone (lib/domain/tones, .tone-N) and what it does, as the settings list says it. */
export const AI_HEAD_TOOL: Record<AiHeadTool, { label: string; tone: number; hint: string }> = {
  new: { label: "New chat", tone: 1, hint: "Starts an empty chat." },
  chats: { label: "Chats", tone: 2, hint: "The list of chats — always shown: it is the only way to an earlier chat." },
  reports: { label: "Saved reports and formats", tone: 3, hint: "The reports and formats kept, to run, share or change." },
  stores: { label: "Tables it keeps", tone: 7, hint: "The tables the assistant keeps for the plant." },
  playbook: { label: "Playbook", tone: 4, hint: "The plant's rules the assistant follows." },
  automations: { label: "Automations", tone: 5, hint: "What it does by itself — for whoever may make automations." },
  memory: { label: "What it remembers about you", tone: 6, hint: "The lines it keeps about each person — hidden, nobody can read, correct or delete theirs." },
  settings: { label: "AI settings", tone: 8, hint: "This page — the owner alone sees it." },
};

/** The tile that cannot be hidden. */
export const AI_HEAD_TOOL_KEPT: AiHeadTool = "chats";

const isTool = (id: string): id is AiHeadTool => (AI_HEAD_TOOLS as readonly string[]).includes(id);
const isDefault = (ids: readonly AiHeadTool[]) => ids.length === AI_HEAD_TOOLS.length && ids.every((id, i) => id === AI_HEAD_TOOLS[i]);

/** The tiles the plant shows, in order, read off what is kept: all of them in
 *  the default order when nothing (or nothing readable) is kept. A name not
 *  known and a second mention of one are passed over; Chats is put first when
 *  what is kept leaves it out. */
export function parseAiHeadTools(kept: string | null | undefined): AiHeadTool[] {
  const ids = [...new Set((kept ?? "").split(",").map((s) => s.trim()))].filter(isTool);
  if (ids.length === 0) return [...AI_HEAD_TOOLS];
  return ids.includes(AI_HEAD_TOOL_KEPT) ? ids : [AI_HEAD_TOOL_KEPT, ...ids];
}

/** The tiles picked on the settings page, checked: each a known tile, once, Chats among them. */
export function validateAiHeadTools(ids: readonly string[]): { ids: AiHeadTool[] } | { error: string } {
  const seen = new Set<string>();
  for (const id of ids) {
    if (!isTool(id)) return { error: "That is not one of the assistant's tools — refresh the page." };
    if (seen.has(id)) return { error: "A tool is listed twice — refresh the page." };
    seen.add(id);
  }
  if (!seen.has(AI_HEAD_TOOL_KEPT)) return { error: "Chats stays on the head — it is the only way to an earlier chat." };
  return { ids: ids as AiHeadTool[] };
}

/** The text to keep for the tiles picked: null for the default itself. */
export function aiHeadToolsText(ids: readonly AiHeadTool[]): string | null {
  return isDefault(ids) ? null : ids.join(",");
}

/** A hidden tile shown again: back before the first shown tile that follows
 *  it in the default order (so off and on again changes nothing), else last. */
export function showAiHeadTool(shown: readonly AiHeadTool[], id: AiHeadTool): AiHeadTool[] {
  if (shown.includes(id)) return [...shown];
  const rank = AI_HEAD_TOOLS.indexOf(id);
  const at = shown.findIndex((x) => AI_HEAD_TOOLS.indexOf(x) > rank);
  return at < 0 ? [...shown, id] : [...shown.slice(0, at), id, ...shown.slice(at)];
}

/** The settings list: the tiles shown, in order, then the hidden ones in the default order. */
export function aiHeadToolRows(shown: readonly AiHeadTool[]): { id: AiHeadTool; on: boolean }[] {
  return [...shown.map((id) => ({ id, on: true })), ...AI_HEAD_TOOLS.filter((id) => !shown.includes(id)).map((id) => ({ id, on: false }))];
}
