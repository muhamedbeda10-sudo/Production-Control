import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ExcelForm } from "@/lib/domain/reports/spec";
import { fillFastForm } from "@/lib/excel/fastForm";
import { fastActionSheet } from "@/lib/server/fastAction";

// A report whose Excel file is a form of its own look (#1443, `form` in its definition): the form as it is handed out,
// kept empty in data/forms, filled in from the report's own read. Nothing of its look is drawn here.

async function fastActionBook(day: string): Promise<Uint8Array | null> {
  const sheet = await fastActionSheet(day);
  if (!sheet) return null;
  return fillFastForm(await readFile(path.join(process.cwd(), "data/forms/fast-action.xlsx")), day, sheet);
}

const FORMS: Record<ExcelForm, (day: string) => Promise<Uint8Array | null>> = { fastAction: fastActionBook };
/** The form filled in for a day; null when nothing is recorded on it. */
export const formBook = (form: ExcelForm, day: string) => FORMS[form](day);
