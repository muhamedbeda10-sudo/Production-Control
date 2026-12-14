import { redirect } from "next/navigation";
import { getCurrentUser, guardTab, hiddenTabsOf, denyScreen } from "@/lib/server/auth";
import { canSeePath } from "@/lib/domain/tabs";
import { auditSince, auditTablesClosedTo, auditTablesLogged, auditTrail } from "@/lib/server/audit";
import { AUDIT_TABLE_LABEL } from "@/lib/domain/audit";
import { PageHead } from "@/components/ui";
import { AuditTrail } from "@/components/AuditTrail";
import { factoryDayISO } from "@/lib/domain/dates";

export const metadata = { title: "Change history — ATC" };
export const dynamic = "force-dynamic";

type Search = { table?: string; action?: string; q?: string; from?: string; to?: string; before?: string };

// The whole audit log for the admins: every change to the orders, the Daily
// log, the Close-out log, the returns and the settings — and, for the owner, the
// accounts and the roles — the newest first, narrowed by what, who and when.
// A deleted row still gone is put back from here.
export default async function ChangeHistoryPage({ searchParams }: { searchParams: Promise<Search> }) {
  await guardTab("/admin/history");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!me.isAdmin) denyScreen("/admin/history");

  const sp = await searchParams;
  // as a screen's History: what the account's own screens show, no more
  const hidden = hiddenTabsOf(me);
  const sees = (path: string) => canSeePath(hidden, path);
  const access = { customers: sees("/tracker") || sees("/orders"), closeout: sees("/closeout") };
  const closed = auditTablesClosedTo(me.isOwner, access);
  const logged = await auditTablesLogged();
  const tables = Object.keys(AUDIT_TABLE_LABEL).filter((t) => !closed.includes(t) && logged.has(t));
  const filter = {
    table: tables.includes(sp.table ?? "") ? sp.table! : "",
    action: ["insert", "update", "delete"].includes(sp.action ?? "") ? sp.action! : "",
    q: (sp.q ?? "").trim().slice(0, 80),
    from: /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : "",
    to: /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to! : "",
  };
  const before = /^\d{1,12}$/.test(sp.before ?? "") ? Number(sp.before) : null;
  const [{ rows, more }, since] = await Promise.all([auditTrail({ ...filter, before }, me.isOwner, access), auditSince()]);

  return (
    <>
      <PageHead title="Change history" sub="Who changed what, and when" />
      <AuditTrail rows={rows} more={more} since={since} today={factoryDayISO(new Date())} filter={filter} paged={before !== null} tables={tables.map((t) => ({ value: t, label: AUDIT_TABLE_LABEL[t] }))} />
    </>
  );
}
