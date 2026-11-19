"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleDot } from "lucide-react";
import { Note, SectionCard } from "@/components/primitives";
import { AiRingEditor } from "@/components/AiRingEditor";
import { useConfirm } from "@/components/DataTable";
import { AiRingLookPicker } from "@/components/AiRingLookPicker";
import { AI_RING_CHOICES, AI_RING_LOOK_DEFS, AI_RING_MAX, DEFAULT_AI_RING } from "@/lib/domain/aiRing";
import type { AiRingItem, AiRingLook } from "@/lib/domain/aiRing";
import { saveAiRingDefault, saveAiRingLook } from "./actions";

// Settings → AI ring: the plant's tiles (up to sixteen, eight to a ring) on the ring a middle click (a
// long press on a phone) opens on any page. Each person sees only the ones
// their assistant can do, and may keep their own from the ring's Customize.
// Who opens it at all is its key on AI assistant settings.

export function AiRingDefault({ tiles, isDefault, look }: { tiles: AiRingItem[]; isDefault: boolean; look: AiRingLook }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  function send(fields: Record<string, string>, save = saveAiRingDefault, saved = "Saved — everyone on the plant's ring sees it on their next page.") {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    setMsg(null);
    start(async () => {
      try {
        const r = await save(fd);
        if (r.ok) { setMsg({ ok: true, text: saved }); router.refresh(); }
        else setMsg({ ok: false, text: r.error ?? "Failed to save." });
      } catch {
        setMsg({ ok: false, text: "The request failed — refresh the page and try again." });
      }
    });
  }
  return (
    <SectionCard
      icon={CircleDot}
      title="AI ring"
      description={`The tiles on the ring a middle click opens on any page (a long press on a phone) — up to ${AI_RING_MAX}, the first at the top and the ones past the eighth on a second ring: the assistant's, and pages to open at once. Each person sees only the ones open to them (their assistant, the pages in their menus), and may keep their own instead. Who opens it is its key on AI assistant settings (AI — quick ring).`}
      end={!isDefault ? <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={async () => (await confirm({ title: "Put the AI ring back to its default eight?", body: "Everyone on the plant's ring sees the default eight on their next page; a person's own ring stays theirs.", confirmLabel: "Reset" })) && send({ reset: "true" })}>Reset to default</button> : undefined}
    >
      <h3 className="ai-ring-looks-title">Look</h3>
      <AiRingLookPicker name="plant-ring-look" value={look} disabled={pending} onPick={(l) => send({ look: l }, saveAiRingLook, `Saved — the ring is drawn as ${AI_RING_LOOK_DEFS[l].label} for everyone who keeps no look of their own.`)} />
      <h3 className="ai-ring-looks-title mt-4">Tiles</h3>
      <AiRingEditor key={tiles.join(",")} initial={tiles} choices={AI_RING_CHOICES} pending={pending} onSave={(ids) => send({ tiles: ids.join(",") })} />
      <Note msg={msg} className="mt-2" />
      {confirmDialog}
      {isDefault && <p className="setting-hint mt-2">Now: the default eight ({DEFAULT_AI_RING.length}).</p>}
    </SectionCard>
  );
}
