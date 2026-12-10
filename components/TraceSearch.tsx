"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useActiveLine } from "@/components/LineContext";
import { traceHref } from "@/lib/domain/links";
import type { ProductLine } from "@/lib/domain/lines";
import { Search } from "lucide-react";
import { Segmented } from "@/components/primitives";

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
      <Segmented label="Trace by" value={mode} onChange={setMode} options={[
        { value: "bom", label: "BOM", title: "Trace a code (BOM)" },
        { value: "mo", label: "MO", title: "Trace an order (MO)" },
      ]} />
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
