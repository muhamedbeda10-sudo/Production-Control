"use server";

import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { chatStatusFor, conversationsOf, inboxData } from "@/lib/server/ai/panel";
import { noInput } from "@/lib/schemas/common";

// What the AI and inbox windows load when they are opened — each the
// person's own, read as the pages read it (lib/server/ai/panel).

export const loadAiChat = action(noInput, "signedIn", async (_, { user }) => {
  const [chat, conversations] = await Promise.all([chatStatusFor(user), conversationsOf(user.id)]);
  if (!chat.visible) throw new UserError("The assistant is not opened for your account.", "forbidden");
  return { status: chat.status, conversations };
}, "open the assistant");

export const loadInbox = action(noInput, "signedIn", async (_, { user }) => inboxData(user.id), "open the inbox");
