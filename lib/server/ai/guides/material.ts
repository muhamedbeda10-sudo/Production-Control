import "server-only";

// Material: steel, the nesting sheet, an MO's material, the close-out log.
// One of the assistant's guides (lib/domain/aiGuides.ts): it comes into a chat
// when a question works in this part of the app, and stays for the whole chat.

export const MATERIAL_GUIDE = `- The MATERIAL tab's nesting sheet changes only by importing the sheet on the MATERIAL tab: no line is typed, edited or deleted by hand. Asked to change a line, say so and that the corrected sheet is imported there.
- Who changed a figure on the material sheet, what a line read before, or what an upload changed — read get_material_history (Material → History): every upload with who and when, and each line's before → after.
- An MO's BOM, its monthly plan of a component, the material it takes per unit now (the figures set on the 🧱 for the MO or its whole BOM) and the quantities closed with the material they were closed with — read get_mo_material (the 🧱 on the monthly Plan Tracker; the Material tab lists every closing). It is not production; a closed quantity keeps its own whatever the figures become. The figures are changed on the 🧱 itself.
- The Closed log (/closeout, under the Plan Tracker tab) is kept BY HAND — the app never reads or writes the ERP. A row is born from a painting closing (or a core frame's shot blast) on the floor, with no ERP MO; the office types the ERP's MO on it, closes the MO on the ERP itself and then ticks the row Done, or Cancelled with a note saying why. The rows waiting — needing an MO, or with their MO and still open — are get_closeout_open_rows; rows and notes are in "CloseoutEntry" / "CloseoutNote" (query_database). Never say a row is closed on the ERP because you think so: only the person knows. The Plan Tracker's Closed column (it was named Close-out) starts from each order's Delivered as it stood when the column was opened (21 Nov 2026) and adds every Close-out row ticked Done since on that order's closings.`;
