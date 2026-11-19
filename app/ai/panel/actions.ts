"use server";

import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import {
  automationsData, chatStatusFor, conversationsOf, inboxData, playbookData, quickIdsOf,
  type AiChatStatus, type AiConversationItem, type AutomationsData, type InboxItemView, type PlaybookRuleView,
} from "@/lib/server/ai/panel";
import type { InboxTab } from "@/lib/domain/inbox";
import type { AiActionView } from "@/lib/domain/aiActions";
import { quickReportsOf, reportsDataFor, type ReportsData } from "@/lib/server/ai/reports";
import { reportView, type ReportView } from "@/lib/server/ai/reportView";
import { getActiveLine } from "@/lib/server/line";
import { factoryDayISO } from "@/lib/domain/dates";
import { aiFileFor } from "@/lib/server/ai/fileAccess";
import { previewForm } from "@/lib/server/ai/formPreview";
import type { FormPreview } from "@/lib/domain/formPreview";
import { aiVisibleFor } from "@/lib/server/ai/access";
import type { AiQuickReport } from "@/lib/domain/aiReports";
import type { AiQuickId } from "@/lib/domain/aiQuickActions";
import { listStores, storeRows, type StoreListItem, type StoreRow } from "@/lib/server/ai/stores";

// What the AI and inbox windows load when a pane is opened — each the
// person's own, read as the pages read it (lib/server/ai/panel).

type Loaded<T> = ({ ok: true } & T) | { ok: false; error: string };

const NOT_LOGGED_IN = { ok: false as const, error: "You are not logged in — refresh the page." };
const CLOSED = { ok: false as const, error: "The assistant is not opened for your account." };

export async function loadAiChat(): Promise<Loaded<{ isOwner: boolean; status: AiChatStatus; conversations: AiConversationItem[]; reports: AiQuickReport[]; quick: AiQuickId[] }>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  const [chat, conversations, reports, quick] = await Promise.all([chatStatusFor(me), conversationsOf(me.id), quickReportsOf(me.id), quickIdsOf(me)]);
  if (!chat.visible) return CLOSED;
  return { ok: true, isOwner: me.isOwner, status: chat.status, conversations, reports, quick };
}

/** The saved reports the chat's tile offers — read again after one is saved or deleted. */
export async function loadAiReports(): Promise<Loaded<{ reports: AiQuickReport[] }>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  const [chat, reports] = await Promise.all([chatStatusFor(me), quickReportsOf(me.id)]);
  if (!chat.visible) return CLOSED;
  return { ok: true, reports };
}

export async function loadInbox(): Promise<Loaded<{ items: InboxItemView[]; actions: AiActionView[]; unread: Record<InboxTab, number> }>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  return { ok: true, ...(await inboxData(me.id)) };
}

export async function loadAutomations(): Promise<Loaded<AutomationsData>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  return { ok: true, ...(await automationsData(me)) };
}

export async function loadPlaybook(): Promise<Loaded<{ rules: PlaybookRuleView[]; canEdit: boolean; left: number }>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  const chat = await chatStatusFor(me);
  if (!chat.visible) return CLOSED;
  return { ok: true, ...(await playbookData(me)) };
}

/** The saved reports and formats the person may run, and the ready-made ones they are offered (the Reports pane). */
export async function loadReports(): Promise<Loaded<ReportsData>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  const [visible, data] = await Promise.all([aiVisibleFor(me), reportsDataFor(me, hiddenTabsOf(me))]);
  if (!visible) return CLOSED;
  return { ok: true, ...data };
}

/** A saved report as it looks, for someone who may run it (its owner, or
 *  anyone the assistant is opened to when it is shared — the form's own
 *  download checks the same): a form's workbook, an Excel report's file made
 *  for its period, a written report's layout — with what can be undone, for
 *  its owner (lib/server/ai/reportView.ts). */
export async function loadReportView(id: number): Promise<Loaded<{ view: ReportView }>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  if (!(await aiVisibleFor(me))) return CLOSED;
  if (!Number.isInteger(id) || id < 1) return { ok: false, error: "There is no such report." };
  const now = new Date();
  const view = await reportView(me, id, { now, todayISO: factoryDayISO(now), line: await getActiveLine() });
  if (!view) return { ok: false, error: "This report is not kept any more — refresh the page." };
  return "error" in view ? { ok: false, error: view.error } : { ok: true, view };
}

/** An Excel file the assistant made or the person attached — a form filled
 *  in — drawn as it looks, for someone who may open the file (their own, or
 *  one an inbox report of theirs carries). */
export async function loadFilePreview(id: number): Promise<Loaded<{ preview: FormPreview }>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  if (!(await aiVisibleFor(me))) return CLOSED;
  if (!Number.isInteger(id) || id < 1) return { ok: false, error: "There is no such file." };
  const file = await aiFileFor(me.id, id, { name: true, kind: true, data: true });
  if (!file) return { ok: false, error: "That file is not kept any more." };
  if (file.kind !== "excel" || !/\.xlsx$/i.test(file.name)) return { ok: false, error: "Only an Excel workbook (.xlsx) can be shown here." };
  const preview = await previewForm({ name: file.name, data: file.data });
  return "error" in preview ? { ok: false, error: preview.error } : { ok: true, preview };
}

/** The assistant's own tables (the Tables pane): every store, with its row count. */
export async function loadStores(): Promise<Loaded<{ stores: StoreListItem[] }>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  const chat = await chatStatusFor(me);
  if (!chat.visible) return CLOSED;
  return { ok: true, stores: await listStores({ archived: true }) };
}

/** One store's rows, for the Tables pane. */
export async function loadStoreRows(id: number): Promise<Loaded<{ rows: StoreRow[] }>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  const chat = await chatStatusFor(me);
  if (!chat.visible) return CLOSED;
  if (!Number.isInteger(id) || id < 1) return { ok: false, error: "There is no such store." };
  return { ok: true, rows: await storeRows(id) };
}
