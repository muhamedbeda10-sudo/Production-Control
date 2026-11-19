"use server";

import type { User } from "@prisma/client";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { aiVisibleFor } from "@/lib/server/ai/access";
import { copyReportFor, deleteReportFor, keepReportIdeaFor, reportFor, shareReportFor, undoFormFor, undoReportFor, updateReportHeadFor } from "@/lib/server/ai/reports";
import { isReportPeriod } from "@/lib/domain/aiReports";
import { reportIdeaByKey, reportIdeaOpenTo } from "@/lib/domain/reportIdeas";

// What the Reports pane (components/AiReportsView.tsx) changes — it is read
// by loadReports, with the other panes' loaders (app/ai/panel/actions.ts). What
// a report makes — its sheets, its layout — is changed through the
// assistant alone, so it is checked as it is run; here the person renames
// their own, sets its period, shares it (an admin's call, as in the chat),
// deletes it, keeps a ready-made one or a copy of a shared one as theirs, and
// puts a report back as it was before its last change (the Undo beside the chat).

type Done = { ok: true } | { ok: false; error: string };

/** The person, when the assistant is opened to them. */
async function guard(): Promise<{ me: User } | { ok: false; error: string }> {
  const me = await getCurrentUser();
  if (!me) return { ok: false, error: "You are not logged in — refresh the page." };
  if (!(await aiVisibleFor(me))) return { ok: false, error: "The assistant is not opened for your account." };
  return { me };
}

const idOf = (v: FormDataEntryValue | null) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** Rename one of the person's own reports, or change what it is for or its period. */
export async function saveReportHead(fd: FormData): Promise<Done> {
  const g = await guard();
  if (!("me" in g)) return g;
  const id = idOf(fd.get("id"));
  if (id === null) return { ok: false, error: "There is no such report." };
  const period = String(fd.get("period") ?? "");
  const known = isReportPeriod(period);
  if (period && !known) return { ok: false, error: "That is not a period a report reads." };
  return updateReportHeadFor(g.me.id, id, { name: String(fd.get("name") ?? ""), about: String(fd.get("about") ?? ""), period: known ? period : null });
}

/** Share one of the person's own reports with everyone, or take it back — an admin's call. */
export async function setReportShared(fd: FormData): Promise<Done> {
  const g = await guard();
  if (!("me" in g)) return g;
  const id = idOf(fd.get("id"));
  if (id === null) return { ok: false, error: "There is no such report." };
  const shared = fd.get("shared") === "true";
  // a shared report's instruction is followed in everyone's chats: an admin's to share
  if (shared && !g.me.isAdmin) return { ok: false, error: "Only an admin may share a report with everyone." };
  return (await shareReportFor(g.me.id, id, shared)) ? { ok: true } : { ok: false, error: `Report #${id} is not yours to change.` };
}

export async function deleteReport(fd: FormData): Promise<Done> {
  const g = await guard();
  if (!("me" in g)) return g;
  const id = idOf(fd.get("id"));
  if (id === null) return { ok: false, error: "There is no such report." };
  return (await deleteReportFor(g.me.id, id)) ? { ok: true } : { ok: false, error: `Report #${id} is not one of your own.` };
}

/** Put one of the person's own reports back as it was before its last change
 *  (the Undo beside the chat): a form through its workbook's history, any
 *  other report through its own. */
export async function undoReportChange(fd: FormData): Promise<Done> {
  const g = await guard();
  if (!("me" in g)) return g;
  const id = idOf(fd.get("id"));
  if (id === null) return { ok: false, error: "There is no such report." };
  const r = await reportFor(g.me.id, { id });
  if (r && r.ownerId !== g.me.id) return { ok: false, error: `Report #${id} is not one of your own.` };
  // one that cannot be read as kept: put back through its own history (which belongs to its owner alone)
  if (!r) {
    const done = await undoReportFor(g.me.id, id);
    return done.ok ? { ok: true } : { ok: false, error: done.error };
  }
  const done = r.spec.form ? await undoFormFor(g.me.id, id) : await undoReportFor(g.me.id, id);
  return done.ok ? { ok: true } : { ok: false, error: done.error };
}

/** A copy of a report the person may run, kept as their own. */
export async function copyReport(fd: FormData): Promise<Done> {
  const g = await guard();
  if (!("me" in g)) return g;
  const id = idOf(fd.get("id"));
  if (id === null) return { ok: false, error: "There is no such report." };
  return copyReportFor(g.me.id, id);
}

/** Keep a ready-made report as the person's own — one whose screens are opened to them. */
export async function keepReportIdea(fd: FormData): Promise<Done> {
  const g = await guard();
  if (!("me" in g)) return g;
  const idea = reportIdeaByKey(fd.get("key"));
  if (!idea) return { ok: false, error: "There is no such ready-made report." };
  if (!reportIdeaOpenTo(idea, hiddenTabsOf(g.me))) return { ok: false, error: "That report reads a screen that is not opened for you." };
  return keepReportIdeaFor(g.me.id, idea);
}
