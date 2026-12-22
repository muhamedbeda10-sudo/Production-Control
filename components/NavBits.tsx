import { ClipboardCheck, Database, FileText, History, House, Library, List, ScrollText, Share, Truck, Users, Wrench } from "lucide-react";
import type { NavIcon } from "@/lib/domain/appNav";

export type IconType = React.ComponentType<{ size?: number; className?: string }>;

/** The menu's icons by the names the navigation model gives them (lib/domain/appNav). */
export const NAV_ICON: Record<NavIcon, IconType> = {
  today: House, orders: List, records: FileText, handover: Truck, report: Share,
  log: ScrollText, attendance: ClipboardCheck, stops: Wrench,
  library: Library, database: Database, forms: FileText, users: Users, history: History,
};
