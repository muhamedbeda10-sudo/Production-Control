import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { getSettings } from "@/lib/server/data";
import { PageHead } from "@/components/ui";
import { RecordWindows } from "./RecordWindows";

export const metadata = { title: "Settings — ATC" };
export const dynamic = "force-dynamic";

// Plant-wide switches: the recording windows (which
// shift and day a production record counts on by the time it is typed) —
// the things that change how several screens behave at once. What a shift is worth is set with the Production
// Workers (Shift hours).
export default async function SettingsPage() {
  await guardTab("/admin/settings");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!me.isAdmin) redirect("/");

  const settings = await getSettings();
  return (
    <div className="space-y-3">
      <PageHead title="Settings" sub="Plant-wide switches — what changes how several screens behave at once" />
      {/* side by side on a wide screen, one under the other on a narrow one */}
      <div className="grid gap-4 xl:grid-cols-2 items-start">
        {/* which shift and day a production record counts on, by the time it is typed */}
        <div className="xl:col-span-2">
          <RecordWindows windows={settings.recordWindows} isDefault={!settings.recordWindowsSet} />
        </div>
      </div>
    </div>
  );
}
