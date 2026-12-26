"use client";

import { useSearchParams } from "next/navigation";
import { Badge, Link, PageHead, Section, Sign } from "hadi-ui";
import { Page } from "hadi-ui/templates";
import { NAV_ICON, NAV_SIGN } from "@/components/NavBits";
import { useNavCounts } from "@/components/navCounts";
import { useCanSee } from "@/components/TabAccess";
import { appNav, PHONE_BAR } from "@/lib/domain/appNav";
import { carryPeriod } from "@/lib/domain/filterCarry";
import { formatFigure } from "@/lib/domain/format";

/** The pages a phone's bar has no room for, each with what waits there, and Setup's. */
export function MorePage({ isAdmin, isOwner }: { isAdmin: boolean; isOwner: boolean }) {
  const canSee = useCanSee(), counts = useNavCounts(), query = useSearchParams().toString(), nav = appNav({ canSee, isAdmin, isOwner }, { pathname: "/more" });
  const waits: Record<string, [number | undefined, string]> = { records: [counts.missing, "not in yet"], handover: [counts.toGive, "to give"] };
  return (
    <Page>
      <PageHead title="More" />
      <div className="new-today">
        <nav className="dash-more" aria-label="More pages">
          {nav.pages.filter((p) => !PHONE_BAR.includes(p.id)).map((p) => {
            const [count, word] = waits[p.id] ?? [undefined, ""];
            return <Link key={p.id} href={carryPeriod(p.href, query)}><Sign name={NAV_SIGN[p.id]} /><b>{p.label}</b>{!!count && <Badge>{formatFigure(count)} {word}</Badge>}<span className="hd-muted">{p.title}</span></Link>;
          })}
        </nav>
        {nav.setup.length > 0 && (
          <Section title="Setup">
            <nav className="dash-more" aria-label="Setup">{nav.setup.map((p) => { const Icon = NAV_ICON[p.icon]; return <Link key={p.id} href={p.href}><Icon size={22} aria-hidden /><b>{p.label}</b><span className="hd-muted">{p.title}</span></Link>; })}</nav>
          </Section>
        )}
      </div>
    </Page>
  );
}
