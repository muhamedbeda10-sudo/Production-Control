"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { startPoll } from "@/lib/poll";
import type { PollPace } from "@/lib/domain/poll";

// The bar is drawn with the page's layout, which moving between pages keeps:
// an account whose screens or rights the owner changed went on seeing its old
// menus until it reloaded by hand. The page asks the server for its access's
// fingerprint (app/api/access) now and then while in front, and redraws
// itself (router.refresh — nothing typed is lost) once that differs from the
// one it was drawn with.

const PACE: PollPace = { visibleMs: 90_000, hiddenMs: null };

export function AccessRefresh({ stamp }: { stamp: string }) {
  const router = useRouter();
  useEffect(() => {
    // the fingerprint already redrawn for, so a redraw that has not landed yet is not asked twice
    let asked: string | null = null;
    const ask = async () => {
      const r = await fetch("/api/access", { cache: "no-store" });
      if (!r.ok) return;
      const body = (await r.json()) as { stamp?: string | null };
      if (body.stamp && body.stamp !== stamp && body.stamp !== asked) {
        asked = body.stamp;
        router.refresh();
      }
    };
    // the page was just drawn with the current stamp: the first ask waits a whole interval
    return startPoll(ask, PACE, PACE.visibleMs);
  }, [stamp, router]);
  return null;
}
