"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Notice, NumberInput, Progress, Section, useToast } from "hadi-ui";
import { setAssistantLimit } from "@/app/assistant/actions";
import { readMonth } from "@/components/pages/assistant/conversation";
import KeptList from "@/components/pages/assistant/KeptList";
import { Page } from "@/components/pages/Page";
import { useLinksAsk } from "@/components/pages/useLinksAsk";
import { MONTH_CEILING } from "@/lib/domain/assistant/money";
import { formatFigure, formatNumber } from "@/lib/domain/format";
import type { Kept } from "@/lib/domain/assistant/kept";
import type { Failed } from "@/lib/domain/result";
import type { AssistantState } from "@/lib/server/assistant/talks";
import { SetupViews, type SetupTab } from "./SetupViews";
import { Strip } from "@/components/pages/strip/Strip";

/** What the assistant's questions cost this month, and the limit it stops at (ADR 0142). */
export function AssistantLimit({ month, kept, tabs, here }: { month: AssistantState; /** What it keeps of the person (#1384). */ kept: readonly Kept[]; tabs: readonly SetupTab[]; here: string }) {
  const router = useRouter(), toast = useToast(), [most, setMost] = useState<number | null>(month.most), [refused, setRefused] = useState<Failed | null>(null), [busy, start] = useTransition();
  const dirty = most !== month.most, ask = useLinksAsk(dirty && "The limit typed here");
  const save = () => start(async () => {
    const r = await setAssistantLimit({ most }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
    setRefused(r.ok ? null : r);
    if (r.ok) { toast("Saved: the assistant stops at the new limit"); void readMonth(); router.refresh(); }
  });
  return (
    <>
      {ask}
      <Strip label="Factory settings" views={<SetupViews label="Factory settings" tabs={tabs} here={here} />} />
      <Page>
        <form className="new-hours" onSubmit={(e) => { e.preventDefault(); if (dirty && most !== null && !busy) save(); }}>
          <Section title="Used this month" note="Each question is counted as it is asked, one that was stopped too. The month begins on the first, Riyadh time.">
            <Progress value={month.spent} of={month.most} tone={month.spent >= month.most ? "danger" : month.near ? "warning" : undefined} label="Used of this month's limit" words={`$${formatNumber(month.spent, 2)} of $${formatNumber(month.most, 2)}, ${formatFigure(month.asks)} ${month.asks === 1 ? "question" : "questions"}`} />
          </Section>
          <Section title="Limit" note="At the limit the assistant stops answering until the first of the next month. The rest of the app is not touched.">
            <div className="new-fix"><Field label="Dollars a month" hint={`${MONTH_CEILING} at most, 0 stops it`}><NumberInput min={0} max={MONTH_CEILING} step={1} disabled={busy} value={most} onChange={setMost} /></Field></div>
          </Section>
          {month.blocked && <Notice tone="warning"><span lang="ar" dir="auto">{month.blocked}</span></Notice>}
          {month.trouble && <Notice tone="warning"><span lang="ar" dir="auto">{month.trouble}</span></Notice>}
          {refused && <Notice tone="danger">{refused.error}</Notice>}
          <Button type="submit" variant="main" busy={busy} disabled={!dirty || most === null} title={most === null ? "Give the limit" : !dirty ? "Nothing is changed yet" : undefined}>Save</Button>
        </form>
        <Section title="What it keeps of you" note="It is told this in every conversation. It changes no rule, no right and no figure."><KeptList kept={kept} /></Section>
      </Page>
    </>
  );
}
