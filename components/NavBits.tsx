import { ChartLine, ClipboardCheck, Database, FileText, History, House, Library, List, ScrollText, Share, Truck, Users, Wrench } from "lucide-react";
import type { SignName } from "hadi-ui";
import type { NavIcon } from "@/lib/domain/appNav";

export type IconType = React.ComponentType<{ size?: number; className?: string }>;

/** The menu's icons by the names the navigation model gives them (lib/domain/appNav). */
export const NAV_ICON: Record<NavIcon, IconType> = {
  today: House, dashboard: ChartLine, orders: List, records: FileText, handover: Truck, report: Share,
  log: ScrollText, attendance: ClipboardCheck, stops: Wrench,
  library: Library, database: Database, forms: FileText, users: Users, history: History,
};

/** The model each of the pages has in the menu, by the page's id. */
export const NAV_SIGN: Record<string, SignName> = { today: "calendar", dashboard: "months", orders: "transformer", records: "sheet", handover: "truck", report: "gauge" };
