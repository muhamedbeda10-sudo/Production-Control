import "server-only";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { resetUserPassword } from "@/app/admin/users/actions";
import { OWNER_ONLY, accountOr } from "./users";
import { formOf, type WriteTool } from "./types";

// Password resets for the assistant — the owner's alone, as Users &
// Permissions is, and only in a live chat with the owner.
//
// A password reset takes no password from the chat: the app makes a random
// temporary one and shows it to the owner once it is set, to hand over in
// person. It cannot be undone, so it waits for the owner's click.

/** The temporary password: three groups of four, from letters and digits
 *  that cannot be misread (no 0/O, 1/l/I) — 14 characters, well over the
 *  screen's own minimum of 8 (MIN_PASSWORD in app/admin/users/actions.ts). */
const PW_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const PW_GROUPS = 3;
const PW_GROUP = 4;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A strong temporary password, made here and never by the model: twelve
 *  characters from PW_ALPHABET, in groups of four ("Xk7m-Pq3r-Tz9w").
 *  Bytes past the alphabet's last whole multiple are skipped, so every
 *  character is equally likely. */
export function temporaryPassword(): string {
  const n = PW_ALPHABET.length;
  const limit = 256 - (256 % n);
  const out: string[] = [];
  while (out.length < PW_GROUPS * PW_GROUP) {
    for (const b of randomBytes(32)) {
      if (b >= limit) continue;
      out.push(PW_ALPHABET[b % n]);
      if (out.length === PW_GROUPS * PW_GROUP) break;
    }
  }
  return Array.from({ length: PW_GROUPS }, (_, g) => out.slice(g * PW_GROUP, (g + 1) * PW_GROUP).join("")).join("-");
}

const OWN_PASSWORD = "Your own password is not reset through the assistant — set it yourself on Users & Permissions (Reset password).";

export const resetUserPasswordTool: WriteTool<{ user: string }> = {
  kind: "write",
  name: "reset_user_password",
  title: "Reset a person's password",
  ownerOnly: true,
  liveOnly: true,
  description:
    "Reset one account's password, as Reset password on Users & Permissions does: the app makes a strong temporary password itself and shows it to the owner once it is set, to give to the person; every session the person has open is signed out. Never take a password from the chat — there is no input for one. Not for the owner's own password (they set it on the screen). It cannot be undone, so it waits for the owner's click.",
  area: "users",
  risk: "destructive",
  schema: { type: "object", properties: { user: { type: "string", minLength: 1, maxLength: 120, description: "The account's email, or its exact name." } }, required: ["user"], additionalProperties: false },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const target = await accountOr(i.user);
    if ("error" in target) return target;
    if (target.id === ctx.user.id || target.isOwner) return { error: OWN_PASSWORD };
    const sessions = await prisma.session.count({ where: { userId: target.id, expiresAt: { gt: ctx.now } } });
    return {
      title: `Reset ${target.name}'s password`,
      summary: `Give ${target.name} (${target.email}) a new temporary password, made by the app and shown to you once it is set${sessions ? ` — ${plural(sessions, "session")} they have open ${sessions === 1 ? "is" : "are"} signed out` : ""}${target.active ? "" : " (the account is deactivated: it still cannot log in until you bring it back)"}. This cannot be undone.`,
      changes: [
        { label: `${target.name} — password`, before: "their current one", after: "a new temporary one, shown to you" },
        ...(sessions ? [{ label: `${target.name} — signed in`, before: plural(sessions, "session"), after: "signed out" }] : []),
      ],
      snapshot: { id: target.id, email: target.email, active: target.active },
    };
  },
  async execute(i, ctx) {
    const target = await accountOr(i.user);
    if ("error" in target) return { ok: false, error: target.error };
    if (target.id === ctx.user.id || target.isOwner) return { ok: false, error: OWN_PASSWORD };
    const password = temporaryPassword();
    const r = await resetUserPassword(formOf({ id: target.id, password }));
    if (!r.ok) return { ok: false, error: r.error };
    return {
      ok: true,
      // the password itself goes on the card once, never into the chat
      message: `${target.name}'s password is reset to a temporary one, shown once on this change's card — give it to them yourself, in person. Every session they had open is signed out.`,
      secret: { label: `${target.name}'s temporary password`, value: password },
    };
  },
};

export const PASSWORD_TOOLS = [resetUserPasswordTool] as const;
