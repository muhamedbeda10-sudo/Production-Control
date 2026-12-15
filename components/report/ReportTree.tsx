"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/Badge";
import { TableEmpty } from "@/components/DataTable";
import type { CellTone, TreeNode, TreeView } from "@/lib/domain/reports/run";

// A report's tree (#828): nodes of nodes drawn as the BoM map draws its order → components → parts (globals.css
// bom-tree, bt-node), each node's colour its badge's tone, each level folding. Display only: the runner made every word.

const STATE: Record<string, string> = { ok: "bt-done", warn: "bt-started", bad: "bt-missing" };
const BADGE: Record<string, "success" | "warning" | "danger"> = { ok: "success", warn: "warning", bad: "danger" };
const stateOf = (n: CellTone) => STATE[n] ?? "bt-idle";

function Node({ node, path, wide }: { node: TreeNode; path: string; wide: boolean }) {
  const [open, setOpen] = useState(node.open);
  const kids = node.kids.length > 0;
  const head = node.h ? <Link prefetch={false} href={node.h} className="font-bold hover:underline">{node.t}</Link> : <b>{node.t}</b>;
  return (
    <li>
      <div className={`bt-node ${wide ? "bt-wide" : ""} ${stateOf(node.n)}`}>
        <div className="flex items-start justify-between gap-1">
          <span className="min-w-0" dir="auto">{head}</span>
          <span className="flex items-center gap-1 shrink-0">
            {node.b && <Badge tone={BADGE[node.n] ?? "neutral"}>{node.b}</Badge>}
            {kids && (
              <button type="button" aria-expanded={open} aria-label={`${open ? "Fold" : "Open"} ${node.t}`} onClick={() => setOpen((o) => !o)} className="text-muted hover:text-foreground">
                {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
              </button>
            )}
          </span>
        </div>
        {node.stats.length > 0 && (
          <div className="mt-1 grid gap-1 text-center text-fine" style={{ gridTemplateColumns: `repeat(${node.stats.length}, minmax(0, 1fr))` }}>
            {node.stats.map((s) => <span key={s.label}><b className="block text-md tabnum">{s.t}</b>{s.label}</span>)}
          </div>
        )}
        {node.sub && <div className="mt-0.5 text-label text-muted" dir="auto">{node.sub}</div>}
      </div>
      {kids && open && <ul>{node.kids.map((k, i) => <Node key={`${i}:${k.t}`} node={k} path={`${path}-${i}`} wide={false} />)}</ul>}
    </li>
  );
}

export function ReportTree({ view }: { view: TreeView }) {
  if (!view.nodes.length) return <TableEmpty framed title={view.empty} />;
  return (
    <div className="min-w-0 space-y-2" id={view.id}>
      {view.title && <h3 className="text-sm font-bold">{view.title}</h3>}
      <div className="bom-tree">
        <ul aria-label={view.title ?? "Tree"}>{view.nodes.map((n, i) => <Node key={`${i}:${n.t}`} node={n} path={String(i)} wide />)}</ul>
      </div>
    </div>
  );
}
