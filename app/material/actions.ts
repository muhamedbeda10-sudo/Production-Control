"use server";

import { userMessage } from "@/lib/server/errors";
import { getMaterialImports, getMaterialRevisions, materialViewer, type MaterialImportView, type MaterialRevisionView } from "@/lib/server/materialHistory";
import { MATERIAL_LINE } from "@/lib/domain/lines";

// The MATERIAL tab's History: the sheets uploaded before (the sheet is no
// longer uploaded — the tab keeps what they recorded) and what each changed
// line by line. Read only; the tab is the transformers'.

const LINE = MATERIAL_LINE;

// ---- the History: every upload and what it changed — read by anyone who sees the tab ----

async function canViewMaterial(): Promise<string | null> {
  return (await materialViewer()) ? null : "You do not have permission for this action — ask the admin.";
}

export async function materialImportsAction(): Promise<{ ok: true; imports: MaterialImportView[] } | { ok: false; error: string }> {
  const error = await canViewMaterial();
  if (error) return { ok: false, error };
  try {
    return { ok: true, imports: await getMaterialImports(LINE) };
  } catch (e) {
    return { ok: false, error: userMessage(e, "read the uploads") };
  }
}

const positiveId = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : undefined);

/** The changes of one upload, or every upload's matching a search (MO, BOM,
 *  part, material, who). */
export async function materialChangesAction(f: { importId?: number; q?: string }): Promise<{ ok: true; rows: MaterialRevisionView[]; more: boolean } | { ok: false; error: string }> {
  const error = await canViewMaterial();
  if (error) return { ok: false, error };
  const q = typeof f?.q === "string" ? f.q.trim().slice(0, 80) : "";
  try {
    return { ok: true, ...(await getMaterialRevisions(LINE, { importId: positiveId(f?.importId), q })) };
  } catch (e) {
    return { ok: false, error: userMessage(e, "read the changes") };
  }
}
