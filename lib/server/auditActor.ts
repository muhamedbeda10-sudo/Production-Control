import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { cookies } from "next/headers";
import type { AuditActor } from "@/lib/db";
import { actingUser, getCurrentUser } from "@/lib/server/auth";
import { VIA_RESTORE } from "@/lib/domain/audit";

// Who the audit log names for a write made now (lib/db.ts asks before every
// write to an audited table):
//   1. the app itself, inside runAsSystem — its clock's jobs run on the back
//      of whichever page happened to tick, and must not be signed with that
//      person's name;
//   2. the person a channel acts for (actingAs: WhatsApp, ADR 0062), else the signed-in person;
//   3. nobody, outside a request (a script, a console).

const system = new AsyncLocalStorage<string>();

/** Run the app's own work — a clock's job, a sync — under the app's name,
 *  whoever's request it happens to run in. */
export function runAsSystem<T>(name: string, fn: () => Promise<T>): Promise<T> {
  return system.run(name, fn);
}

const restoring = new AsyncLocalStorage<true>();

/** Run a write-back from the log (a deleted row restored) so the log says the
 *  row was put back, by the signed-in person, and not recorded anew. */
export function runAsRestore<T>(fn: () => Promise<T>): Promise<T> {
  return restoring.run(true, fn);
}

const viaAi = new AsyncLocalStorage<true>();

/** Run a write the assistant makes for the signed-in person (a card it
 *  proposes) so the log names them, marked as made by the assistant. */
export function runViaAi<T>(fn: () => Promise<T>): Promise<T> {
  return viaAi.run(true, fn);
}

/** The signed-in person, found once per request: a request's cookie store is
 *  one object, so it keys the answer (a handler outside React's render has no
 *  cache of its own, and a batch of writes would look the session up each time). */
const perRequest = new WeakMap<object, Promise<AuditActor | null>>();

async function signedIn(): Promise<AuditActor | null> {
  const as = actingUser();
  if (as) return { id: as.id, name: as.name, via: null };
  const store = await cookies();
  let found = perRequest.get(store);
  if (!found) {
    found = getCurrentUser().then((u) => (u ? { id: u.id, name: u.name, via: null } : null));
    perRequest.set(store, found);
  }
  return found;
}

export async function currentAuditActor(): Promise<AuditActor | null> {
  const app = system.getStore();
  if (app) return { id: null, name: app, via: "system" };
  try {
    const me = await signedIn();
    if (me && restoring.getStore()) return { ...me, via: VIA_RESTORE };
    return me && viaAi.getStore() ? { ...me, via: "ai" } : me;
  } catch {
    // no request to read a session from
    return null;
  }
}
