import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/db";
import { COLOURS_KEY, tableKeyOf, viewSettingsOf, type ColourLimits, type TableView, type ViewSettings, type ViewTableId } from "@/lib/domain/viewSettings";

// The screens' looks kept as data (ADR 0115, #875): read once a request for the app shell, written only through the
// API's cards (lib/server/ai/tools/viewSettings.ts). The table's trigger keeps every change in Change history.

/** Every stored look, checked (a row the checker no longer passes is left out). */
export const readViewSettings = cache(async (): Promise<ViewSettings> => viewSettingsOf(await prisma.viewSetting.findMany({ select: { key: true, value: true } })));

/** The stored rows as they are, with when and by whom (the API's read). */
export async function viewSettingRows(): Promise<{ key: string; value: unknown; updatedAt: string; updatedBy: string | null }[]> {
  const rows = await prisma.viewSetting.findMany({ orderBy: { key: "asc" } });
  return rows.map((r) => ({ key: r.key, value: r.value, updatedAt: r.updatedAt.toISOString(), updatedBy: r.updatedBy }));
}

async function put(key: string, value: object | null, by: string | null) {
  if (value === null) await prisma.viewSetting.deleteMany({ where: { key } });
  else await prisma.viewSetting.upsert({ where: { key }, create: { key, value, updatedBy: by }, update: { value, updatedBy: by } });
}

/** Keeps a checked table view (null: the table opens plain again). */
export const saveTableView = (id: ViewTableId, view: TableView | null, by: string | null) => put(tableKeyOf(id), view as object | null, by);
/** Keeps checked colour limits (null: back to the app's own). */
export const saveColours = (c: ColourLimits | null, by: string | null) => put(COLOURS_KEY, c as object | null, by);
