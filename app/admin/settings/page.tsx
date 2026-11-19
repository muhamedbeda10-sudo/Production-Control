import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { getSettings } from "@/lib/server/data";
import { PageHead } from "@/components/ui";
import { MachinePlanningToggle } from "./MachinePlanningToggle";
import { AiRingDefault } from "./AiRingDefault";
import { RecordWindows } from "./RecordWindows";
import { DEFAULT_AI_RING, parseAiRing, ringLookFor } from "@/lib/domain/aiRing";

export const metadata = { title: "Settings — ATC" };
export const dynamic = "force-dynamic";

// Plant-wide switches: planning onto machines, the recording windows (which
// shift and day a production record counts on by the time it is typed) and
// the plant's AI ring — the things that change how several screens behave at
// once. What a shift is worth is set with the Production
// Workers (Shift hours).
export default async function SettingsPage() {
  await guardTab("/admin/settings");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!me.isAdmin) redirect("/");

  const settings = await getSettings();
  // the plant's AI ring as kept (null: its default eight)
  const plantRing = parseAiRing(settings.aiRing);
  return (
    <div className="space-y-3">
      <PageHead title="Settings" sub="Plant-wide switches — what changes how several screens behave at once" />
      {/* side by side on a wide screen, one under the other on a narrow one */}
      <div className="grid gap-4 xl:grid-cols-2 items-start">
        <MachinePlanningToggle initialOn={settings.machinePlanning} />
        {/* which shift and day a production record counts on, by the time it is typed */}
        <div className="xl:col-span-2">
          <RecordWindows windows={settings.recordWindows} isDefault={!settings.recordWindowsSet} />
        </div>
        <div className="xl:col-span-2">
          <AiRingDefault tiles={plantRing ?? [...DEFAULT_AI_RING]} isDefault={plantRing === null} look={ringLookFor({ personal: null, plant: settings.aiRingLook })} />
        </div>
      </div>
    </div>
  );
}
