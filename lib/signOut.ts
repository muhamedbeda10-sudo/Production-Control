// Signing out of this device. The browser's push subscription belongs to the
// account that turned notifications on; left behind, the next person to sign
// in on a shared tablet would see the previous account's inbox on its screen.
// So the device is unsubscribed first, then the session ends. Client-only.

import { logoutAction, logoutEverywhereAction } from "@/app/login/actions";
import { turnPushOff } from "@/lib/pushClient";

async function pushOff(): Promise<void> {
  try {
    await turnPushOff();
  } catch {
    // no notifications on this device, or the browser refused — the sign-out still stands
  }
}

/** A sign-out the server could not finish fails here, as it did before it answered a Result: the session is still live. */
function stillSignedIn(r: { ok: boolean; error?: string } | undefined): void {
  if (r && !r.ok) throw new Error(r.error);
}

export async function signOut(): Promise<void> {
  await pushOff();
  stillSignedIn(await logoutAction());
}

/** Every device this account is signed in on is signed out, this one too. */
export async function signOutEverywhere(): Promise<void> {
  await pushOff();
  stillSignedIn(await logoutEverywhereAction());
}
