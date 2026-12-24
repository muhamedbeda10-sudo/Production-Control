"use client";

import { Badge, Empty, Link, Section, TreeTable } from "hadi-next";
import { newHref } from "@/lib/domain/newPages";
import type { TreeNode, TreeView } from "@/lib/domain/reports/run";
import { hadiTone } from "./look";

type Node = TreeNode & { at: string; under: Node[] };
const keyed = (nodes: readonly TreeNode[], at = ""): Node[] => nodes.map((n, i) => { const key = `${at}${i}`; return { ...n, at: key, under: keyed(n.kids, `${key}-`) }; });
const openTo = (nodes: readonly TreeNode[]): number => (nodes.some((n) => n.open && n.kids.length) ? 1 + Math.max(...nodes.map((n) => (n.open ? openTo(n.kids) : 0))) : 0);

/** A report's tree (#828): an order, its components, their parts, each with its state and its figures. */
export function ReportTree({ view }: { view: TreeView }) {
  if (!view.nodes.length) return <Empty title={view.empty} />;
  const rows = keyed(view.nodes), heads = new Map<string, true>();
  const read = (ns: readonly Node[]) => ns.forEach((n) => { n.stats.forEach((s) => heads.set(s.label, true)); read(n.under); });
  read(rows);
  const table = (
    <TreeTable label={view.title ?? "Tree"} rows={rows} rowKey={(n) => n.at} under={(n) => (n.under.length ? n.under : undefined)} startOpen={openTo(view.nodes)} columns={[
      { id: "name", header: "Name", value: (n) => n.t, width: 320, cell: (n) => <span className="new-two"><span dir="auto">{n.h ? <Link href={newHref(n.h)}>{n.t}</Link> : <b>{n.t}</b>}</span>{n.sub && <span className="hd-muted" dir="auto">{n.sub}</span>}</span> },
      { id: "state", header: "State", value: (n) => n.b ?? null, width: 130, cell: (n) => (n.b ? <Badge tone={hadiTone(n.n)}>{n.b}</Badge> : null) },
      ...[...heads.keys()].map((label) => ({ id: label, header: label, kind: "number" as const, width: 110, value: (n: Node) => n.stats.find((s) => s.label === label)?.v ?? null, cell: (n: Node) => n.stats.find((s) => s.label === label)?.t ?? null })),
    ]} />
  );
  return <div id={view.id}>{view.title ? <Section title={view.title} level={3}>{table}</Section> : table}</div>;
}
