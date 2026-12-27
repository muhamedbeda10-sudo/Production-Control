"use server";

import { action } from "@/lib/server/action";
import { bomTree } from "@/lib/server/bomTree";
import { dayTree } from "@/lib/server/dayTree";
import { UserError } from "@/lib/server/errors";
import { countsOf, photosFeed, recordsFeed } from "@/lib/server/recordsPage";
import { pageDay } from "@/lib/server/pageDay";
import { bomTreeSchema } from "@/lib/schemas/bomTree";
import { dayPaperSchema, dayTreeSchema } from "@/lib/schemas/dayTree";

/** The tree of an order or a BoM, on the day of the page it stands on (#1398); no day = the newest recorded one. */
export const readBomTree = action(bomTreeSchema, { can: "trace.read" }, async ({ line, mo, bom, day }) => {
  const d = day || (await pageDay({})).newest, tree = await bomTree(line, mo ? { mo } : { bom }, d);
  if (!tree) throw new UserError("Nothing is on the plans or the parts maps under this name.", "error");
  return tree;
}, "draw the tree");

/** What a day's papers came to, BoM by BoM (#1398), and how many of its rows wait for an answer. */
export const readDayTree = action(dayTreeSchema, { can: "log.read" }, async ({ day, shift }) => {
  const [tree, feed] = await Promise.all([dayTree(day, { shift }), recordsFeed(day, day)]);
  if (!tree) throw new UserError("Nothing is recorded on this day.", "error");
  return { ...tree, look: feed ? countsOf(feed, shift ?? "full").look : 0 };
}, "draw the day's tree");

/** One paper as the records keep it: its photo, its words and its review mark (#1400). */
export const readDayPaper = action(dayPaperSchema, { can: "log.read" }, ({ recording }) => photosFeed([recording]), "open the paper");
