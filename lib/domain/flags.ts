// Feature flags (ADR 0031, Standard 13): a part of the app the owner turns on for himself first, then for some
// accounts, then for everyone, without a deploy; and the few switches the server used to keep in its environment.
// Each flag is registered here with the issue it belongs to and, for a rollout, the day it must be gone by (the
// flag removed and its code kept or dropped): tests/flags.test.ts fails on a flag past that day, and on a stored
// flag that is not registered. The state is a FeatureFlag row (Admin → Feature flags, audited); no row = off.

export const FLAG_STATES = ["off", "owner", "users", "all"] as const;
export type FlagState = (typeof FLAG_STATES)[number];

export const FLAG_STATE_LABEL: Record<FlagState, string> = {
  off: "Off",
  owner: "Owner only",
  users: "Chosen accounts",
  all: "Everyone",
};

export interface FlagDef {
  label: string;
  /** What turning it on does, as the owner reads it. */
  description: string;
  /** The GitHub issue it belongs to. */
  issue: number;
  /** "rollout": a new part going out step by step, removed by `removeBy` (YYYY-MM-DD).
   *  "switch": a lasting on/off the plant keeps (what an environment variable used to be); no end day. */
  kind: "rollout" | "switch";
  removeBy?: string;
}

export const FLAGS = {
  aiImports: {
    label: "AI reads files",
    description:
      "The AI reads the papers on the Plan Tracker's Read papers (the only way production is recorded), the weekly plan's Excel on Orders, and a plan file's columns when its layout changed. Off: papers cannot be read and recorded, and the weekly plan goes in by hand.",
    issue: 290,
    kind: "switch",
  },
  whatsapp: {
    label: "Assistant on WhatsApp",
    description:
      "A message to the factory's WhatsApp number from a number registered on an account (Users) reaches the assistant as that person, with their rights: a paper photo or a typed line is recorded on a Confirm button, a question is answered. Off for an account: its messages get nothing. Needs the WhatsApp settings on the server.",
    issue: 535,
    kind: "rollout",
    removeBy: "2027-06-30",
  },
} as const satisfies Record<string, FlagDef>;

export type FlagKey = keyof typeof FLAGS;
export const FLAG_KEYS = Object.keys(FLAGS) as FlagKey[];

export function isFlagKey(x: unknown): x is FlagKey {
  return typeof x === "string" && Object.hasOwn(FLAGS, x);
}

export function isFlagState(x: unknown): x is FlagState {
  return typeof x === "string" && (FLAG_STATES as readonly string[]).includes(x);
}

/** A flag as it is stored. */
export interface FlagRow {
  key: string;
  state: string;
  userIds: number[];
}

/** Whether a flag is on for this account. Off for an unknown state; the owner is in from "owner" up. */
export function flagOn(row: FlagRow | undefined, user: { id: number; isOwner: boolean } | null): boolean {
  switch (row?.state) {
    case "all":
      return true;
    case "users":
      return !!user && (user.isOwner || row.userIds.includes(user.id));
    case "owner":
      return !!user?.isOwner;
    default:
      return false;
  }
}

/** Every registered flag, on or off for this account: what the layout hands the client. */
export function resolveFlags(rows: readonly FlagRow[], user: { id: number; isOwner: boolean } | null): Record<FlagKey, boolean> {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return Object.fromEntries(FLAG_KEYS.map((k) => [k, flagOn(byKey.get(k), user)])) as Record<FlagKey, boolean>;
}
