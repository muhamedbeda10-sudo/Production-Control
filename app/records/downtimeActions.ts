"use server";

import { action } from "@/lib/server/action";
import { refreshFigures } from "@/lib/server/refresh";
import { addStop, deleteStop, updateStop, type DowntimeSaved } from "@/lib/server/downtimeWrites";
import { addDowntimeSchema, deleteDowntimeSchema, updateDowntimeSchema } from "@/lib/schemas/downtime";

// Shifts → machine stops: the page's writes over lib/server/downtimeWrites.ts (the API's cards use the same). A stop that
// may repeat a recorded one is refused with code "conflict"; sent again with `anyway` it is saved (ADR 0133).

export const addDowntime = action(addDowntimeSchema, "signedIn", async (fd): Promise<DowntimeSaved> => {
  const saved = await addStop(fd);
  refreshFigures();
  return saved;
}, "record the stop");

export const deleteDowntime = action(deleteDowntimeSchema, "signedIn", async ({ id }) => {
  const done = await deleteStop(id);
  refreshFigures();
  return done;
}, "delete the stop");

/** Machine/name/department and factory day stay attached to the original record. */
export const updateDowntime = action(updateDowntimeSchema, "signedIn", async (fd): Promise<DowntimeSaved> => {
  const saved = await updateStop(fd);
  refreshFigures();
  return saved;
}, "save the stop");
