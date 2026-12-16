"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { saveRequest } from "@/lib/server/requests";
import { requestSchema } from "@/lib/schemas/requests";

// Requests (#998): a request changed on its screen (status, due, answer, numbers …), saved as the API's card saves it.
export const saveRequestAction = action(requestSchema, { can: "requests.edit" }, async (input, { user }) => {
  const saved = await saveRequest(input, user.name ?? user.email ?? null);
  revalidatePath("/requests");
  return saved;
}, "save the request");
