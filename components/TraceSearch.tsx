"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useActiveLine } from "@/components/LineContext";
import { traceHref } from "@/lib/domain/links";
import type { ProductLine } from "@/lib/domain/lines";
import { Search } from "lucide-react";

/** Jump box: type any MO or BOM and trace it directly (no need to arrive from
 *  a link). A small toggle picks whether the text is a code (BOM) or an order
 *  (MO); BOM is the default. */
export function TraceSearch({ initial = "", initialMode = "bom", line }: { initial?: string; initialMode?: "bom" | "mo"; line?: ProductLine }) {
  const router = useRouter();
  // a code is searched on the line the page is tracing (`line`, else the one
  // on screen); an order opens on its own
  const active = useActiveLine();
  const [q, setQ] = useState(initial);
  const [mode, setMode] = useState<"bom" | "mo">(initialMode);
  const go = () => {
    const v = q.trim();
    if (v) router.push(mode === "mo" ? traceHref({ mo: v }) : traceHref({ bom: v, line: line ?? active }));
  };
  return (
    <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
      <div className="seg" role="group" aria-label="Trace by">
        {(["bom", "mo"] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)} className={mode === m ? "on" : ""} aria-pressed={mode === m} title={m === "bom" ? "Trace a code (BOM)" : "Trace an order (MO)"}>
            {m.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="relative max-sm:flex-1">
        <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && go()}
          placeholder={mode === "bom" ? "Trace a code (BOM)…" : "Trace an order (MO)…"}
          aria-label={mode === "bom" ? "Trace a code (BOM)" : "Trace an order (MO)"}
          className="ctl pl-8 w-full sm:w-64 ltr"
        />
      </div>
      <button type="button" onClick={go} className="btn btn-primary btn-sm" disabled={!q.trim()}>
        Trace
      </button>
    </div>
  );
}
