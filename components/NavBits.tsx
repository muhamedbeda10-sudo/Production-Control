import { ChartLine, ClipboardCheck, Database, FileText, History, House, Library, List, ScrollText, Share, Users, Wrench } from "lucide-react";
import type { SignName } from "hadi-ui";
import type { NavIcon } from "@/lib/domain/appNav";

export type IconType = React.ComponentType<{ size?: number; className?: string }>;

/** The menu's icons by the names the navigation model gives them (lib/domain/appNav). */
export const NAV_ICON: Record<NavIcon, IconType> = {
  today: House, orders: List, plans: ChartLine, records: FileText, report: Share,
  log: ScrollText, attendance: ClipboardCheck, stops: Wrench,
  library: Library, database: Database, forms: FileText, users: Users, history: History,
};

/** The model each of the five pages has in the menu, by the page's id. */
export const NAV_SIGN: Record<string, SignName> = { today: "calendar", orders: "transformer", plans: "months", records: "sheet", report: "gauge" };
