// Signing out of this device (client-only). The old notification worker (public/notify-sw.js) retires itself and its
// push subscription on its own, so a sign-out only ends the session.

import { logoutAction, logoutEverywhereAction } from "@/app/login/actions";

/** A sign-out the server could not finish fails here, as it did before it answered a Result: the session is still live. */
function stillSignedIn(r: { ok: boolean; error?: string } | undefined): void {
  if (r && !r.ok) throw new Error(r.error);
}

export async function signOut(): Promise<void> {
  stillSignedIn(await logoutAction());
}

/** Every device this account is signed in on is signed out, this one too. */
export async function signOutEverywhere(): Promise<void> {
  stillSignedIn(await logoutEverywhereAction());
}
