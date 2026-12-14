"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { addStop, deleteStop, updateStop, type DowntimeSaved } from "@/lib/server/downtimeWrites";
import { addDowntimeSchema, deleteDowntimeSchema, updateDowntimeSchema } from "@/lib/schemas/downtime";

// Shifts → machine stops: the page's writes over lib/server/downtimeWrites.ts (the API's cards use the same).

const PATHS = ["/shifts", "/"];
const revalidate = () => { for (const p of PATHS) revalidatePath(p); };

export const addDowntime = action(addDowntimeSchema, "signedIn", async (fd): Promise<DowntimeSaved> => {
  const saved = await addStop(fd);
  revalidate();
  return saved;
}, "record the stop");

export const deleteDowntime = action(deleteDowntimeSchema, "signedIn", async ({ id }) => {
  const done = await deleteStop(id);
  revalidate();
  return done;
}, "delete the stop");

/** Machine/name/department and factory day stay attached to the original record. */
export const updateDowntime = action(updateDowntimeSchema, "signedIn", async (fd): Promise<DowntimeSaved> => {
  const saved = await updateStop(fd);
  revalidate();
  return saved;
}, "save the stop");
