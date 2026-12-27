import { ChartLine, ClipboardCheck, Database, FileText, History, House, Library, List, ScrollText, Share, Users, Wrench } from "lucide-react";
import type { NavIcon } from "@/lib/domain/appNav";

export type IconType = React.ComponentType<{ size?: number; className?: string }>;

/** The menu's icons by the names the navigation model gives them (lib/domain/appNav). */
export const NAV_ICON: Record<NavIcon, IconType> = {
  today: House, orders: List, plans: ChartLine, report: Share,
  log: ScrollText, attendance: ClipboardCheck, stops: Wrench,
  library: Library, database: Database, forms: FileText, users: Users, history: History,
};

/** The pages' own models in the menu, in the order they stand on their sheet (components/pages/signs, how they are made: its README). */
const SIGNS = ["today", "orders", "plans", "report", "setup"] as const;

/** A page's model: at rest, and lit where it is the page on screen (app/(app)/pages.css). The word beside it says the name. */
export function NavSign({ page }: { page: string }) {
  const at = SIGNS.findIndex((s) => s === page);
  // hd-sign: the library's menu makes room for a sign by that name
  return at < 0 ? null : <span aria-hidden className="hd-sign nav-sign" style={{ "--at": at } as React.CSSProperties} />;
}
