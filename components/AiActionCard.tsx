"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Check, Loader2, ShieldCheck, X } from "lucide-react";
import { decideAiActionCard } from "@/app/ai/actions";
import { AI_ACTION_STATUS_LABEL, type AiActionCard as Card, type AiActionStatus } from "@/lib/domain/aiActions";

// One approval card under an answer: what the assistant prepared, line by
// line, and Approve / Reject while it waits. Approved, the app checks the data
// still reads as it did, then makes the change as this person; the card then
// says what it did (or why it did not).

const TONE: Record<AiActionStatus, string> = {
  proposed: "pill-info", executing: "pill-info", executed: "pill-ok", failed: "pill-bad", rejected: "pill-muted", stale: "pill-warn", expired: "pill-muted", undone: "pill-muted",
};

export function AiActionCard({ card: initial }: { card: Card }) {
  const [card, setCard] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // a card waiting past its day reads as expired without a round trip (as of when it was drawn)
  const [drawnAt] = useState(() => Date.now());
  const expired = card.status === "proposed" && card.expiresAtISO !== null && Date.parse(card.expiresAtISO) <= drawnAt;
  const status: AiActionStatus = expired ? "expired" : card.status;
  const open = status === "proposed";

  const decide = (approve: boolean) => start(async () => {
    setError(null);
    const r = await decideAiActionCard(card.id, approve).catch(() => null);
    if (r?.ok && r.card) setCard(r.card);
    else setError(r?.error ?? "Could not reach the app — try again.");
  });

  return (
    <section className={`ai-action ai-action-${status}`} aria-label={`Approval card: ${card.title}`}>
      <header className="ai-action-head">
        {card.risk === "high" ? <AlertTriangle size={15} className="text-warn-fg shrink-0" aria-hidden /> : <ShieldCheck size={15} className="text-brand-ink shrink-0" aria-hidden />}
        <strong className="ai-action-title" dir="auto">{card.title}</strong>
        <span className={`pill ${TONE[status]}`}>{pending ? "Running…" : AI_ACTION_STATUS_LABEL[status]}</span>
      </header>
      <p className="ai-action-summary" dir="auto">{card.summary}</p>
      {card.changes.length > 0 && (
        <dl className="ai-action-changes">
          {card.changes.map((c) => (
            <div key={c.label}>
              <dt>{c.label}</dt>
              <dd dir="auto">{c.before ? <><s className="text-muted">{c.before}</s> → </> : null}{c.after}</dd>
            </div>
          ))}
        </dl>
      )}
      {card.result && status === "executed" && <p className="ai-action-note text-ok-fg" dir="auto"><Check size={13} className="inline -mt-0.5 me-1" aria-hidden />{card.result}</p>}
      {card.error && <p className="ai-action-note text-bad-fg" dir="auto">{card.error}</p>}
      {error && <p className="ai-action-note text-bad-fg" role="alert" dir="auto">{error}</p>}
      {open && (
        <div className="ai-action-buttons no-print">
          <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => decide(true)}>
            {pending ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Check size={14} aria-hidden />} Approve
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => decide(false)}>
            <X size={14} aria-hidden /> Reject
          </button>
          {card.expiresAtISO && <span className="text-xs text-muted">Valid until the end of today</span>}
        </div>
      )}
    </section>
  );
}
