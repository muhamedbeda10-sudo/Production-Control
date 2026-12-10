"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LINE_LABEL, PRODUCT_LINES, hrefWithLine, lineSwitchHref } from "@/lib/domain/lines";
import { useActiveLine } from "@/components/LineContext";
import { LINE_ICON } from "@/components/icons";
import { useCanSee } from "@/components/TabAccess";

// The switch between the plant's two product lines, in the page head of each
// screen whose rows depend on the line: the same Plan Tracker, showing
// transformers or LV panels. Both are always on screen, the one shown is lit
// (an icon and the line's short name, its full name in the tooltip), and each
// is a link — the line is part of the address, so a bookmark or a link sent to
// a colleague opens the same line. Moving to the other line starts its screen
// fresh: a filter set for one line's rows (an MO, a month, a weekly plan)
// means nothing on the other's. The Plan Tracker's view (Monthly / Weekly) is
// the one thing kept: both lines have both views (audit UI-1).

function Icon({ line }: { line: keyof typeof LINE_ICON }) {
  const I = LINE_ICON[line];
  return <I size={16} aria-hidden />;
}

export function LineSwitch() {
  const line = useActiveLine();
  const path = usePathname();
  const view = useSearchParams().get("view");
  // a line whose screen here is switched off for the account (the Plan
  // Tracker's two are apart) is not offered; with one line left there is
  // nothing to switch
  const canSee = useCanSee();
  const lines = PRODUCT_LINES.filter((l) => l === line || canSee(hrefWithLine(path, l)));
  if (lines.length < 2) return null;
  return (
    <nav className="seg" aria-label="Product line">
      {lines.map((l) => (
        <Link key={l} href={lineSwitchHref(path, l, view)} aria-current={l === line ? "page" : undefined} className={`seg-icon ${l === line ? "on" : ""}`} title={LINE_LABEL[l]} aria-label={`${l}: ${LINE_LABEL[l]}`}>
          <Icon line={l} />
          {/* the short name too: on a touch screen no tooltip tells the two icons apart (audit UI-15) */}
          <span className="seg-word">{l}</span>
        </Link>
      ))}
    </nav>
  );
}
