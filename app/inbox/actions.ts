"use server";

import { removeLegacyDevice } from "@/lib/server/inbox";
import { action } from "@/lib/server/action";
import { removeDeviceSchema } from "@/lib/schemas/inbox";

/** Stop notifications to this device. */
export const removeInboxDevice = action(removeDeviceSchema, "signedIn", async ({ endpoint }, { user }) => {
  await removeLegacyDevice(user.id, endpoint);
}, "stop notifications to this device");
