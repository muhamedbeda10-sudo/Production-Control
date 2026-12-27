import { opened } from "@/components/pages/opened";
import { redirect } from "next/navigation";
import { NewCounts } from "@/components/pages/NewCounts";
import { HistoryView } from "@/components/pages/setup/HistoryView";
import { AUDIT_TABLE_LABEL } from "@/lib/domain/audit";
import { canSeePath } from "@/lib/domain/tabs";
import { auditSince, auditTablesClosedTo, auditTablesLogged, auditTrail } from "@/lib/server/audit";
import { denyScreen, getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Change history — ATC" };
export const dynamic = "force-dynamic";

type Search = { table?: string; action?: string; q?: string; from?: string; to?: string; before?: string };
const dayOf = (v?: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v! : "");

/** Change history, built anew (#1289): the admins' whole audit log, narrowed by what, who and when. */
export default function NewHistoryPage(props: { searchParams: Promise<Search> }) { return opened(page(props)); }

async function page({ searchParams }: { searchParams: Promise<Search> }) {
  await guardTab("/admin/history");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!me.isAdmin) denyScreen("/admin/history");
  const sp = await searchParams, hidden = hiddenTabsOf(me);
  // as a screen's own history: what this account's screens show, no more
  const access = { customers: canSeePath(hidden, "/orders"), closeout: canSeePath(hidden, "/handover") };
  const closed = auditTablesClosedTo(me.isOwner, access), logged = await auditTablesLogged();
  const tables = Object.keys(AUDIT_TABLE_LABEL).filter((t) => !closed.includes(t) && logged.has(t));
  const filter = { table: tables.includes(sp.table ?? "") ? sp.table! : "", action: ["insert", "update", "delete"].includes(sp.action ?? "") ? sp.action! : "", q: (sp.q ?? "").trim().slice(0, 80), from: dayOf(sp.from), to: dayOf(sp.to) };
  const before = /^\d{1,12}$/.test(sp.before ?? "") ? Number(sp.before) : null;
  const [{ rows, more }, since, d] = await Promise.all([timed("new.history", () => auditTrail({ ...filter, before }, me.isOwner, access)), auditSince(), pageDay({})]);
  return <><NewCounts d={d} /><HistoryView rows={rows} more={more} since={since} filter={filter} paged={before !== null} tables={tables.map((t) => ({ value: t, label: AUDIT_TABLE_LABEL[t] }))} /></>;
}
