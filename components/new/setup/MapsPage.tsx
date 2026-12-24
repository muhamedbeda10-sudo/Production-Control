"use client";

import { useRouter } from "next/navigation";
import { Segmented } from "hadi-next";
import { useAddress } from "@/components/new/useAddress";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { partsMapHref } from "@/lib/domain/links";
import { newHref } from "@/lib/domain/newPages";
import { PartsMap } from "./PartsMap";
import { SetupViews, type SetupTab } from "./SetupViews";

/** The parts maps of a line on Setup: the map picked is in the address, so a link opens it. */
export function MapsPage({ line, lines, model, tabs, here }: { line: ProductLine; /** The lines whose maps this person may change. */ lines: readonly ProductLine[]; model: string; tabs: readonly SetupTab[]; here: string }) {
  const router = useRouter(), [picked, setPicked] = useAddress("bom");
  return <PartsMap line={line} model={picked || model} onModel={setPicked} views={<SetupViews label="Parts maps" tabs={tabs} here={here} />}
    lines={lines.length > 1 && <Segmented label="Line" value={line} onChange={(l) => router.push(newHref(partsMapHref(l as ProductLine)))} options={lines.map((l) => ({ value: l, label: LINE_NAME[l] }))} />} />;
}
