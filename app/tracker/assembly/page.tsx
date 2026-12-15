import { redirect } from "next/navigation";

// Assembly readiness left the app (Beda 15-12): its orders and statuses are the Plan Tracker's (Delayed, Missing parts,
// In progress, Not started, Ready to close; an MO's Parts window). An old link opens the Plan Tracker on its filter.
export default async function AssemblyPage({ searchParams }: { searchParams: Promise<{ line?: string; month?: string; filter?: string }> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  if (sp.line) q.set("line", sp.line);
  if (sp.month) q.set("month", sp.month);
  if (sp.filter) q.set("status", sp.filter);
  redirect(`/tracker${q.size ? `?${q}` : ""}`);
}
