"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { AVATAR_TYPES, avatarFileError } from "@/lib/domain/avatar";
import { SNIFF_BYTES, sniffImage } from "@/lib/domain/uploadFiles";
import { dropStored, storeChecked } from "@/lib/server/uploads";
import { noInput } from "@/lib/schemas/common";
import { avatarSchema } from "@/lib/schemas/profile";

// A person's own photo for the bar's round button. Only ever their own: the
// account comes from the session, never from the form. Stored the way note
// photos are — in the Blob store where there is one, else on the server's
// disk behind /uploads/avatars — and the photo it replaces is deleted.

export const setAvatar = action(avatarSchema, "signedIn", async ({ photo }, { user }) => {
  // the type is what the bytes are, not what the browser said
  const bytes = Buffer.from(await photo.arrayBuffer());
  const type = sniffImage(new Uint8Array(bytes.subarray(0, SNIFF_BYTES))) ?? "";
  const bad = avatarFileError(type, bytes.length);
  if (bad) throw new UserError(bad);
  const url = await storeChecked("avatars", AVATAR_TYPES[type], bytes);

  const before = user.avatarUrl;
  await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: url } });
  await dropStored(before);
  revalidatePath("/", "layout");
}, "save the photo");

export const removeAvatar = action(noInput, "signedIn", async (_, { user }) => {
  if (!user.avatarUrl) return;
  await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: null } });
  await dropStored(user.avatarUrl);
  revalidatePath("/", "layout");
}, "remove the photo");
