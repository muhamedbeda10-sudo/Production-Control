"use client";

import Link from "next/link";
import { useId } from "react";
import {
  Settings, ClipboardList, Table2, BookOpenCheck, ListChecks, Users, ClipboardCheck, Wrench, Sparkles, HardHat, Factory, History, Layers, Boxes, ChartColumn, Clock, Bot, Rotate3d,
  Truck, CalendarRange, Cog, Library, Database, Files, Route, Gauge, FileChartColumn, LayoutDashboard, FileSearch, Package, Puzzle, AlarmClock, Search, FileWarning, ListTree, Cpu,
} from "lucide-react";
import { LaserCutterIcon, WeldingIcon, PowderCoatIcon } from "@/components/icons";
import type { NavIcon } from "@/lib/domain/appNav";
import { toneAt } from "@/lib/domain/tones";

export type IconType = React.ComponentType<{ size?: number; className?: string }>;

/** The menu's icons by the names the navigation model gives them (lib/domain/appNav). */
export const NAV_ICON: Record<NavIcon, IconType> = {
  planning: CalendarRange, orders: ClipboardList, plans: Files, machinePlan: Cog, capacity: Gauge,
  tracking: Table2, tracker: Table2, dailyLog: BookOpenCheck, dailyReport: FileChartColumn, closing: Boxes, closed: ChartColumn, trace: Route,
  floor: ListChecks, floor3d: Rotate3d, laser: LaserCutterIcon, welding: WeldingIcon, shotblast: Sparkles, painting: PowderCoatIcon, delivered: Truck,
  material: Layers, shifts: Clock, attendance: ClipboardCheck, stops: Wrench,
  rpDash: LayoutDashboard, rpSources: FileSearch, rpDetails: Package, rpPieces: Puzzle, rpDelayed: AlarmClock, rpMtr: Truck, rpMachines: Cpu, rpGaps: FileWarning, rpItems: ListTree, rpSearch: Search,
  admin: Settings, plant: Factory, workers: HardHat, library: Library, database: Database, users: Users, ai: Bot, history: History,
};

/** A row of a menu in the assistant's tiles' look: a tile in its own
 *  colour, its name, and what it holds under it — read out as the row's
 *  description, not as part of its name. */
export function MenuRow({ href, label, hint, icon: Icon, active, tone, className = "" }: { href: string; label: string; hint?: string; icon: IconType; active: boolean; tone: number; className?: string }) {
  const id = useId();
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-labelledby={hint ? `${id}-l` : undefined}
      aria-describedby={hint ? `${id}-h` : undefined}
      className={`menu-row ${toneAt(tone)} ${active ? "menu-row-on" : ""} ${className}`}
    >
      <span className="tone-tile" aria-hidden><Icon size={16} /></span>
      {hint ? (
        <span className="menu-row-text">
          <span id={`${id}-l`}>{label}</span>
          <span id={`${id}-h`} className="menu-row-hint">{hint}</span>
        </span>
      ) : label}
    </Link>
  );
}
