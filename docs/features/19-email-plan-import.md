# Weekly plan by e-mail

`app/api/integrations/email-plan/route.ts` takes the e-mail, `lib/server/emailPlanImport.ts` prepares the import, and `lib/domain/emailPlan.ts` holds the reading rules and checks.
n8n on the plant's server watches the planning mailbox and posts each weekly-plan e-mail here (set-up: [docs/integrations/n8n-email-plan.md](../integrations/n8n-email-plan.md)).

- **Nothing is imported by itself.** The e-mail becomes an import card in the owner's inbox, the same card the assistant prepares (`import_weekly_plan` in `lib/server/ai/tools/imports.ts`): the importer's own dry run, run only when the owner approves it, and only while a fresh dry run still reads the same.
- **The plan number and week** are read by rule first (`guessByRule`): the number from the subject ("Plan 28", "week-28", "خطة رقم 28"), else the file's name, else its one `week-N` sheet; the date only when the subject names exactly one (2026-11-22 or day first, 22/11/2026).
  What the rules leave open, Claude reads from the subject, the text, the file's and sheets' names (`claude-haiku-5-5`, on the assistant's key, counted in AI usage); it must say both are stated, never guessed from the latest plan.
  The e-mail's text is passed as data inside tags it cannot close, and the answer is checked like the rules' own.
- **Checks** (`checkGuess`): no card when the number or date is missing, or the week is more than 21 days back or 60 ahead.
  The inbox message points out a plan already imported (approving replaces it, or moves it to the new week), an older plan, skipped numbers, or a first day on another weekday than the latest plan's.
- **Who approves:** the first active owner (who holds `plans.import`); the card and file are theirs, the file kept in an assistant chat named "E-mail: <subject>" for the usual 14 days.
- **When it cannot be prepared** the owner's inbox says why, links the chat holding the file and the Import page, and suggests the subject form "Plan 28 - 22/11/2026".
- **The same file twice** (n8n retrying) answers with the card already waiting, nothing new made.
- **Access:** the route is outside the session gate (`proxy.ts`) and takes only `Authorization: Bearer <EMAIL_IMPORT_KEY>` (compared in constant time); without the key set on the server it answers 503 and does nothing.
  Excel only, at most 4 MB (the assistant's file limit), multipart form fields `file`, `subject`, `body`, `from`.
- Writes are signed "E-mail import" in the audit log (`runAsSystem`); the import itself, once approved, is the owner's, marked as the assistant's doing, and raises the usual `plan.imported` event.
