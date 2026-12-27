"use client";

import { useRouter } from "next/navigation";
import { LineFilter } from "@/components/pages/strip/Strip";
import { useAddress } from "@/components/pages/useAddress";
import type { ProductLine } from "@/lib/domain/lines";
import { partsMapHref } from "@/lib/domain/links";
import { PartsMap } from "./PartsMap";
import { SetupViews, type SetupTab } from "./SetupViews";

/** The parts maps of a line on Setup: the map picked is in the address, so a link opens it. */
export function MapsPage({ line, lines, model, tabs, here }: { line: ProductLine; /** The lines whose maps this person may change. */ lines: readonly ProductLine[]; model: string; tabs: readonly SetupTab[]; here: string }) {
  const router = useRouter(), [picked, setPicked] = useAddress("bom");
  return <PartsMap line={line} model={picked || model} onModel={setPicked} views={<SetupViews label="Parts maps" tabs={tabs} here={here} />}
    lines={<LineFilter value={line} lines={lines} all={false} onPick={(l) => router.push(partsMapHref(l as ProductLine))} />} />;
}
