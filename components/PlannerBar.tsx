"use client";

import {
  ArrowRight, BadgeCheck, CalendarDays, Check, CirclePlus, ClipboardCheck, ClipboardList, Download, FileSpreadsheet, FileWarning, FolderOpen, Gauge,
  Hourglass, LayoutGrid, LoaderCircle, Play, Plus, RefreshCw, Save, Shapes, ShieldAlert, ShieldCheck, Sparkles, Trash2, Upload, X,
} from "lucide-react";
import { SearchBox } from "@/components/FilterControls";
import { LiftedBar } from "@/components/LiftedBar";
import type { IconType } from "@/components/NavBits";
import { Badge, type BadgeTone, STATUS_TONE } from "@/components/Badge";
import { HoverSelect } from "@/components/HoverSelect";
import type { PlannerBarItem, PlannerBarOption, PlannerPillTone } from "@/lib/domain/plannerBar";
import { Segmented } from "@/components/primitives";

// The planner's page bar, drawn here (lib/domain/plannerBar): the frame names
// what its page's bar holds, this draws it up in the top bar like every page's
// bar — in this app's own buttons, switches and pills — and hands each press
// back. An icon the frame names that this list does not know is left out.

const ICON: Record<string, IconType> = {
  "arrow-right": ArrowRight, "badge-check": BadgeCheck, "calendar-days": CalendarDays, check: Check, "circle-plus": CirclePlus,
  "clipboard-check": ClipboardCheck, "clipboard-list": ClipboardList, download: Download, "file-spreadsheet": FileSpreadsheet,
  "file-warning": FileWarning, "file-exclamation-point": FileWarning, "folder-open": FolderOpen, gauge: Gauge, hourglass: Hourglass, "layout-grid": LayoutGrid, play: Play, plus: Plus,
  "refresh-cw": RefreshCw, save: Save, shapes: Shapes, "shield-alert": ShieldAlert, "shield-check": ShieldCheck, sparkles: Sparkles,
  "trash-2": Trash2, upload: Upload, x: X,
};
// the brand green is not a status here (components/Badge): the planner's brand pill reads as information
const TONE: Record<PlannerPillTone, BadgeTone> = { ...STATUS_TONE, brand: "info" };

function Glyph({ name, busy, size = 14 }: { name?: string; busy?: boolean; size?: number }) {
  if (busy) return <LoaderCircle size={size} className="animate-spin" aria-hidden />;
  const Icon = name ? ICON[name] : undefined;
  return Icon ? <Icon size={size} aria-hidden /> : null;
}

const optionText = (o: PlannerBarOption) => (o.count ? `${o.label} (${o.count})` : o.label);

function Item({ item, locked, onPress }: { item: PlannerBarItem; locked: boolean; onPress: (id: string, value?: string) => void }) {
  if (item.kind === "search") {
    return <SearchBox value={item.value} placeholder={item.label} maxLength={256} disabled={locked} onChange={(v) => onPress(item.id, v)} />;
  }
  if (item.kind === "text" || (item.kind === "button" && item.status)) {
    const pill = (
      <Badge tone={TONE[item.kind === "text" ? item.tone : item.status!]} title={item.kind === "text" ? item.title : undefined}
        icon={(item.busy || (item.icon && ICON[item.icon])) ? <Glyph name={item.icon} busy={item.busy} size={12} /> : undefined}>{item.label}</Badge>
    );
    // a status that is pressed (a plan's release badge) opens its detail in the frame
    return item.kind === "text" ? <span role="status" className="inline-flex min-w-0">{pill}</span>
      : <button type="button" className="pill-btn" disabled={item.disabled || locked} title={item.title ?? item.label} onClick={() => onPress(item.id)}>{pill}</button>;
  }
  if (item.kind === "button") {
    const drawn = !!item.icon && ICON[item.icon] !== undefined;
    // its icon alone where the planner draws it so; a quiet button with an icon is its icon on a phone —
    // named to a screen reader and in its tooltip either way
    const hide = drawn && item.compact ? "sr-only" : drawn && item.tone !== "primary" ? "max-sm:sr-only" : undefined;
    return (
      <button type="button" className={`btn btn-sm btn-${item.tone}`} disabled={item.disabled || item.busy || locked} title={item.title ?? item.label} onClick={() => onPress(item.id)}>
        <Glyph name={item.icon} busy={item.busy} />
        <span className={hide}>{item.label}</span>
      </button>
    );
  }
  if (item.look === "select") {
    return <HoverSelect className="min-w-0 max-w-[16rem]" value={item.value} label={item.label} options={item.options} disabled={locked} onChange={(v) => onPress(item.id, v)} />;
  }
  return (
    <Segmented label={item.label} value={item.value} disabled={locked} onChange={(v) => onPress(item.id, v)}
      options={item.options.map((o) => ({ value: o.value, label: o.label, icon: <Glyph name={o.icon} />, word: optionText(o) }))} />
  );
}

export function PlannerBar({ items, locked, onPress }: {
  items: PlannerBarItem[];
  /** A dialog is open in the frame: the bar is shown, not pressed, until it closes. */
  locked: boolean;
  onPress: (id: string, value?: string) => void;
}) {
  if (items.length === 0) return null;
  const start = items.filter((i) => !i.end), end = items.filter((i) => i.end);
  return (
    <LiftedBar className={`toolbar-row no-print ${locked ? "opacity-60" : ""}`}>
      {start.map((i) => <Item key={i.id} item={i} locked={locked} onPress={onPress} />)}
      {end.length > 0 && (
        <span className="ms-auto flex flex-wrap items-center gap-2">
          {end.map((i) => <Item key={i.id} item={i} locked={locked} onPress={onPress} />)}
        </span>
      )}
    </LiftedBar>
  );
}
