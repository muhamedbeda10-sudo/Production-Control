"use client";

import { Fragment, useState } from "react";
import {
  ArrowDown, ArrowUp, Plus, Search, X,
  BookOpenCheck, Bot, BotMessageSquare, Boxes, CircleDot, CalendarDays, ChartColumnBig, ClipboardCheck, ClipboardList, Factory, HardHat, Inbox, Layers,
  LayoutDashboard, MessagesSquare, PackageMinus, Rotate3d, Route, SlidersHorizontal, History, Sparkles, Table2, Timer, Users, Warehouse, Wrench, type LucideIcon,
} from "lucide-react";
import { QUICK_ICON } from "@/components/AiQuickActions";
import { LaserCutterIcon, PowderCoatIcon, WeekPlanIcon, WeldingIcon } from "@/components/icons";
import { ModalActions } from "@/components/Modal";
import { IconTag } from "@/components/Badge";
import { AI_RING_INNER, AI_RING_MAX, ringItemKind, tileLabel, type AiRingItem, type AiRingKind } from "@/lib/domain/aiRing";
import { ringPageOf, type RingPageId } from "@/lib/domain/ringPages";
import type { AiQuickId } from "@/lib/domain/aiQuickActions";
import { toneFor } from "@/lib/domain/tones";

// The AI ring's tiles (eight to a ring, two rings), picked and put in order — the plant's on Settings,
// a person's own from the ring's Customize. The first sits at the top of the
// ring, the rest follow clockwise; past the eighth they go on the second ring. `choices`: the tiles that may go on it —
// the assistant's, the search and the pages it opens.

type PageIcon = LucideIcon | React.ComponentType<{ size?: number; className?: string }>;
/** Each page's icon — the one its menu entry carries (components/AppNav.tsx). */
const PAGE_ICON: Record<RingPageId, PageIcon> = {
  tracker: Table2, handover: BookOpenCheck, closeout: Boxes,
  dashboard: LayoutDashboard, "dash-material": ChartColumnBig, "dash-consumables": ChartColumnBig, "dash-closeout": ChartColumnBig,
  material: Layers, physical: Warehouse, consumables: PackageMinus, floor3d: Rotate3d,
  shifts: ClipboardCheck, downtime: Wrench,
  cut: LaserCutterIcon, welding: WeldingIcon, shotblast: Sparkles, painting: PowderCoatIcon,
  "lv-punching": LaserCutterIcon, "lv-bending": LaserCutterIcon, "lv-painting": PowderCoatIcon,
  chat: MessagesSquare, inbox: Inbox, trace: Route, ai: BotMessageSquare,
  orders: ClipboardList, import: WeekPlanIcon, calendar: CalendarDays, settings: SlidersHorizontal, history: History,
  workers: HardHat, machines: Factory, "standard-times": Timer, users: Users, "ai-settings": Bot,
};

/** A ring item's icon: the assistant tile's, the page's, or the search's —
 *  a plain dot for one with none, so a tile missing its icon never brings the page down. */
export function ringItemIcon(id: AiRingItem): PageIcon {
  const page = ringPageOf(id);
  const icon = page ? PAGE_ICON[page.id as RingPageId] : ringItemKind(id) === "app" ? Search : QUICK_ICON[id as AiQuickId];
  return icon ?? CircleDot;
}

/** The editor's groups, in the order the list offers them. */
const KIND_GROUPS: readonly { kind: AiRingKind; label: string }[] = [
  { kind: "tile", label: "The assistant" },
  { kind: "app", label: "Search — opens at once" },
  { kind: "page", label: "Pages — opens at once" },
];

export function AiRingEditor({ initial, choices, pending, onSave, saveLabel = "Save", extra, inModal = false }: {
  initial: readonly AiRingItem[];
  choices: readonly AiRingItem[];
  pending: boolean;
  onSave: (ids: AiRingItem[]) => void;
  saveLabel?: string;
  /** More buttons beside Save (a reset). */
  extra?: React.ReactNode;
  /** In a popup: its buttons in the popup's own bar. */
  inModal?: boolean;
}) {
  const [ids, setIds] = useState<AiRingItem[]>(() => initial.filter((id) => choices.includes(id)));
  const [adding, setAdding] = useState("");
  const left = choices.filter((id) => !ids.includes(id));
  const move = (i: number, by: number) =>
    setIds((xs) => {
      const j = i + by;
      if (j < 0 || j >= xs.length) return xs;
      const next = [...xs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const changed = ids.join(",") !== initial.join(",");

  return (
    <div className="flex flex-col gap-3">
      <ol className="ai-ring-picks" aria-label="The ring's tiles, from the top clockwise">
        {ids.map((id, i) => {
          const Icon = ringItemIcon(id);
          return (
            <Fragment key={id}>
            {i === AI_RING_INNER && <li className="ai-ring-picks-split" aria-hidden>The second ring</li>}
            <li className={`ai-ring-pick ${toneFor(id)}`}>
              <span className="tabnum text-muted text-[length:var(--fs-sm)] w-4 text-center" aria-hidden>{i + 1}</span>
              <span className="tone-tile tone-tile-sm" aria-hidden><Icon size={14} /></span>
              <span className="min-w-0 flex-1 truncate font-semibold">{tileLabel(id)}</span>
              {ringItemKind(id) === "page" && <IconTag kind="ringPage" />}
              <button type="button" className="icon-btn" onClick={() => move(i, -1)} disabled={pending || i === 0} aria-label={`Move ${tileLabel(id)} earlier`} title="Earlier"><ArrowUp size={14} /></button>
              <button type="button" className="icon-btn" onClick={() => move(i, 1)} disabled={pending || i === ids.length - 1} aria-label={`Move ${tileLabel(id)} later`} title="Later"><ArrowDown size={14} /></button>
              <button type="button" className="icon-btn" onClick={() => setIds((xs) => xs.filter((x) => x !== id))} disabled={pending} aria-label={`Take ${tileLabel(id)} off the ring`} title="Take it off"><X size={14} /></button>
            </li>
            </Fragment>
          );
        })}
      </ol>
      {ids.length === 0 && <p className="text-sm text-muted">No tile on the ring — add one below.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <select className="ctl min-w-0 flex-1" value={adding} onChange={(e) => setAdding(e.target.value)} disabled={pending || ids.length >= AI_RING_MAX || left.length === 0} aria-label="A tile to add to the ring">
          <option value="">{ids.length >= AI_RING_MAX ? `The ring is full (${AI_RING_MAX})` : left.length === 0 ? "Every tile is on it" : "Add a tile…"}</option>
          {KIND_GROUPS.map((g) => {
            const inGroup = left.filter((id) => ringItemKind(id) === g.kind);
            return inGroup.length > 0 && (
              <optgroup key={g.kind} label={g.label}>
                {inGroup.map((id) => <option key={id} value={id}>{tileLabel(id)}</option>)}
              </optgroup>
            );
          })}
        </select>
        <button
          type="button" className="btn btn-sm btn-secondary" disabled={pending || !adding || ids.length >= AI_RING_MAX}
          onClick={() => { if (adding) setIds((xs) => [...xs, adding as AiRingItem]); setAdding(""); }}
        >
          <Plus size={14} aria-hidden /> Add
        </button>
      </div>
      {inModal ? (
        <ModalActions start={<span className="text-[length:var(--fs-sm)] text-muted tabnum">{ids.length} of {AI_RING_MAX}</span>}>
          {extra}
          <button type="button" className="btn btn-primary" disabled={pending || ids.length === 0 || !changed} onClick={() => onSave(ids)}>{pending ? "Saving…" : saveLabel}</button>
        </ModalActions>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm btn-primary" disabled={pending || ids.length === 0 || !changed} onClick={() => onSave(ids)}>{pending ? "Saving…" : saveLabel}</button>
          {extra}
          <span className="ms-auto text-[length:var(--fs-sm)] text-muted tabnum">{ids.length} of {AI_RING_MAX}</span>
        </div>
      )}
    </div>
  );
}
