import { AI_BLOCK_PREFIX, aiUsablePerms, parsePerms, serializePerms } from "./permissions";

// The person as the assistant acts for them: their own rights (the owner's
// all of them — lib/server/auth.ts gives them before this), less the ones the
// owner kept the assistant off on AI assistant settings. Every AI tool — and
// the app's own action it runs through, inside runAsActor — checks rights on
// this user, so a right kept off is refused wherever it is asked for, in a
// chat, an automation or a background job. Never more than the person.

export function aiActor<U extends { perms: string }>(user: U): U {
  const perms = user.perms ?? "";
  // nothing kept off: the person as they are
  if (!perms.includes(AI_BLOCK_PREFIX)) return user;
  return { ...user, perms: serializePerms(aiUsablePerms(parsePerms(perms))) };
}
