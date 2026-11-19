import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { getFloor } from "@/lib/server/floor3d";
import { getFloorToday } from "@/lib/server/floorMachines";
import { factoryToday, toISODate } from "@/lib/domain/dates";
import { replayDay } from "@/lib/domain/floorAsOf";
import { journeysSeen } from "@/lib/domain/floorJourney";
import { PageHead } from "@/components/ui";
import { PrintHeader } from "@/components/PrintHeader";
import { Floor3DClient } from "@/components/Floor3DClient";

export const metadata = { title: "3D Floor — ATC" };
export const dynamic = "force-dynamic";

// The 3D FLOOR: the plant drawn in 3D, each bay holding the pieces it has
// finished and the next has not taken — what is done, and where it stands
// now (components/Floor3DClient.tsx). Both lines on one floor; read only —
// the figures are the Plan Trackers'.

export default async function FloorPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  // the session and the tab, before anything is read
  await guardTab("/floor");
  // the machines and the people are other screens' figures, and an order's journey its Plan Tracker's: each shown only
  // to an account that sees that screen (getFloorToday, journeysSeen)
  const hidden = hiddenTabsOf(await getCurrentUser());
  // ?day= an earlier day: the floor as the open orders' records had it at that day's end (lib/domain/floorAsOf.ts) —
  // the machines and the people are today's alone, and an earlier day shows none
  const nowISO = toISODate(factoryToday());
  const earlier = replayDay((await searchParams).day, nowISO);
  const [floor, today] = await Promise.all([getFloor({ day: earlier }), earlier ? { machines: null, planned: false, crew: null } : getFloorToday(hidden)]);
  return (
    <div>
      <PrintHeader title="3D Floor — finished pieces by bay" stamped />
      <PageHead title="3D Floor" sub="The finished pieces standing in each bay" />
      <Floor3DClient
        lots={floor.lots} delivered={floor.delivered} deliveredToday={floor.deliveredToday} capacity={floor.capacity}
        journeys={journeysSeen(floor.journeys, hidden)} todayISO={floor.todayISO} asOfISO={floor.asOfISO} nowISO={nowISO}
        machines={today.machines} planned={today.planned} crew={today.crew}
      />
    </div>
  );
}
