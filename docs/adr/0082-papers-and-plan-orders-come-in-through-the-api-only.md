# Papers and plan orders come in through the API only

Amended ADR 0077, since superseded by ADR 0142 (the papers typed by hand on Record papers; the plan files by their layout on Plan orders) and the "one order by hand" of #400. The rules of a recording (ADR 0041, the per-line rights, the duplicate checks) and of a plan change (#400: a cancel or a model corrected needs its reason) stay as they are.

## Context

Beda 13-12 (#625), after the AI left the app (#589): the Plan Tracker still had **Record papers** (photos kept, rows typed by hand, Confirm) and **Plan orders** (a monthly file, or one order by hand). He asked why they are there with the AI gone and said: «اى حاجه كانت تعتمد ع ال AI شيلها». The papers come in on WhatsApp and Hermes records them every 5 minutes through the API (ADR 0079); the plan files and the reports are Claude's through the API (#603, #604). Nobody types on those two screens any more.

## Decision

1. **The Plan Tracker records nothing.** Record papers (`ReportIntake`, `app/report/intakeActions.ts`, `/api/report/read`, `/api/report/checks`) and Plan orders (`PlanOrdersButton`, `PlanUpload`, `app/tracker/planUploadActions.ts`) leave the app, with the code only they used (`lib/schemas/intake.ts`, `lib/schemas/planUpload.ts`, the review's sealed files and drafts).
2. **The one way in is the API**, on approval cards saved by the same server functions as before:
   - papers: `propose_record_papers` over `lib/server/paperIntake.ts` (`recordPaperRows`: the per-line right, the stage-ahead reason, the duplicate flags), a WhatsApp waiting paper or a photo sent by `POST /api/v1/files`;
   - a monthly plan file: `propose_plan_file` (#603) over `lib/server/planFiles.ts` and `reviewPlanFile` / `savePlanFile`;
   - **one order by hand** (new): `propose_plan_order`, the Plan orders form's fields on a card (a new order, its quantity, a cancel = 0, a TR remark, its model corrected, the reason kept in Change history), read by the same typed-order readers (`typedOrderFile`, `typedBoxOrderFile`, `typedOrderPlanFile`), so a correction is still possible without the screen. Right: `plans.file` (the line's plan import key), all three lines.
3. **What stays on the screens:** attendance typed on Shifts, "No production", the Log's fix / void / put back, the Orders Registry's weekly import (TR), the parts maps on Admin › Planning library. They are manual work Beda did not ask to remove and none of them depended on the AI.
4. **What stays for the API and the alerts:** the tools and cards, `runViaAi`, the waiting papers, the Inbox (the morning alert and the week's summary land there), `ai_reader` (the API's SQL tool).

## Consequences

- If the API is down, nothing is recorded until it is back: the papers wait on WhatsApp as waiting papers, and Hermes catches up.
- A person with the rights but no token cannot record a paper or change a plan order in the app. The owner makes a token for the account that needs one (Users).
- The rights keep their keys (`report.record`, `plans.import`, `lv.plans`, `mb.plans`): the cards check them as the screens did.
