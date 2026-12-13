"use server";

import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { pushPublicKey, readSubscription } from "@/lib/server/push";
import { inboxData, inboxHead, inboxPopups } from "@/lib/server/inbox";
import { noInput } from "@/lib/schemas/common";
import { deleteItemsSchema, markReadSchema, removeDeviceSchema, saveDeviceSchema } from "@/lib/schemas/inbox";

// A person's own inbox — the reminders and messages the app sent them — and
// the devices they turned notifications on for. Each person reads, marks
// and clears only their own.

/** The whole inbox, newest first, for its page and its window. */
export const loadInbox = action(noInput, "signedIn", async (_, { user }) => inboxData(user.id), "open the inbox");

/** The bell's number and the newest unread item — polled while the app is open. */
export const pollInbox = action(noInput, "signedIn", async (_, { user }) => inboxHead(user.id), "read the inbox");

/** The newest unread items — each pops up on the screen once. */
export const loadInboxPopups = action(noInput, "signedIn", async (_, { user }) => inboxPopups(user.id), "read the inbox");

/** Mark items read — the ones given, or all of them. */
export const markInboxRead = action(markReadSchema, "signedIn", async ({ ids }, { user }) => {
  await prisma.aiInboxItem.updateMany({ where: { userId: user.id, readAt: null, ...(ids === "all" ? {} : { id: { in: ids } }) }, data: { readAt: new Date() } });
}, "mark it read");

/** Clear items out of the inbox. */
export const deleteInboxItems = action(deleteItemsSchema, "signedIn", async ({ ids }, { user }) => {
  await prisma.aiInboxItem.deleteMany({ where: { userId: user.id, id: { in: ids } } });
}, "remove it");

/** The key a device subscribes under. */
export const inboxPushKey = action(noInput, "signedIn", async () => {
  try {
    return await pushPublicKey();
  } catch (e) {
    console.error("push: no key", e);
    throw new UserError("Notifications cannot be turned on right now — try again later.", "error");
  }
}, "turn notifications on");

/** Keep this device's subscription for the person signed in on it (a device
 *  someone else used before is theirs now). */
export const saveInboxDevice = action(saveDeviceSchema, "signedIn", async ({ subscription, userAgent }, { user }) => {
  const sub = readSubscription(subscription);
  if (!sub) throw new UserError("This browser's push service is not one the app knows.");
  await prisma.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: { userId: user.id, ...sub, userAgent },
    update: { userId: user.id, p256dh: sub.p256dh, auth: sub.auth, userAgent, failures: 0 },
  });
}, "save the device");

/** Stop notifications to this device. */
export const removeInboxDevice = action(removeDeviceSchema, "signedIn", async ({ endpoint }, { user }) => {
  await prisma.pushSubscription.deleteMany({ where: { userId: user.id, endpoint } });
}, "stop notifications to this device");
