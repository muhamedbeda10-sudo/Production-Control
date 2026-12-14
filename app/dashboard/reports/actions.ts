"use server";

import { action } from "@/lib/server/action";
import { prepareReportCopy } from "@/lib/server/reportCopies";
import { prepareReportSchema } from "@/lib/schemas/reports";

// The Reports flow's one action (#784, ADR 0102): make (or take again) this account's copy of the report and its review.
// The preview's sheets and the export are routes (app/api/reports/[id]), which read the copy's own bytes.

export const prepareReportAction = action(prepareReportSchema, { can: "report.read" },
  async ({ kind, day, shift, range }, { user }) => prepareReportCopy(user, kind, day, shift, range), "prepare the report");
