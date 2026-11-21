"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/server/auth";
import { AVATAR_TYPES, avatarFileError } from "@/lib/domain/avatar";
import { SNIFF_BYTES, sniffImage } from "@/lib/domain/uploadFiles";
import { dropStored, storeChecked } from "@/lib/server/uploads";
import { userMessage } from "@/lib/server/errors";

// A person's own photo for the bar's round button. Only ever their own: the
// account comes from the session, never from the form. Stored the way note
// photos are — in the Blob store where there is one, else on the server's
// disk behind /uploads/avatars — and the photo it replaces is deleted.

interface Result {
  ok: boolean;
  error?: string;
}

export async function setAvatar(formData: FormData): Promise<Result> {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "You are not logged in — refresh the page." };
    const file = formData.get("photo");
    if (!(file instanceof File)) return { ok: false, error: "Choose a photo." };
    // the type is what the bytes are, not what the browser said
    const bytes = Buffer.from(await file.arrayBuffer());
    const type = sniffImage(new Uint8Array(bytes.subarray(0, SNIFF_BYTES))) ?? "";
    const bad = avatarFileError(type, bytes.length);
    if (bad) return { ok: false, error: bad };
    if (!process.env.BLOB_READ_WRITE_TOKEN && process.env.VERCEL) {
      // the server's disk does not survive a deployment there
      return { ok: false, error: "Photo storage is not configured — ask the admin." };
    }
    const url = await storeChecked("avatars", AVATAR_TYPES[type], bytes, type);

    const before = user.avatarUrl;
    await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: url } });
    await dropStored(before);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the photo") };
  }
}

export async function removeAvatar(): Promise<Result> {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "You are not logged in — refresh the page." };
    if (!user.avatarUrl) return { ok: true };
    await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: null } });
    await dropStored(user.avatarUrl);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e, "remove the photo") };
  }
}
