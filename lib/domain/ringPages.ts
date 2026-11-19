// The pages the AI ring may hold ("page:tracker", … — lib/domain/aiRing): a
// tile that opens a page at once, no assistant. The same places the bar, the
// drawer and the tools menu list (components/AppNav.tsx), each open to whoever
// that menu shows it to: the screen not switched off for them (lib/domain/tabs),
// the Floor and the machines only with machine planning on, the tools by
// their own key or to an admin, the owner's two to the owner.
// Pure — who the person is comes in from lib/server/aiRing.

import { MACHINE_ONLY_FLOOR_PAGES, canSeePath, seesOnAnyLine } from "./tabs";
import { hrefWithLine, type ProductLine } from "./lines";

export interface RingPage {
  id: string;
  href: string;
  /** Its name on the ring and in its editor. */
  label: string;
  /** Who it is open to beyond the screens switched on: an admin (or, with
   *  `perm`, whoever holds that key instead), the owner, or whoever the
   *  assistant is open to. */
  need?: "admin" | "owner" | "ai";
  perm?: string;
  /** Only while machine planning is on (Punching's Floor page, the machine list). */
  machines?: boolean;
}

/** A department's page on the Floor. One that records its department (every
 *  transformer department, the panels' stages after Punching) stands whether
 *  or not the plant plans by machine; Punching's page is its machines alone
 *  (MACHINE_ONLY_FLOOR_PAGES). */
const floor = (id: string, path: string, line: ProductLine, label: string): RingPage => ({ id, href: hrefWithLine(path, line), label, ...(MACHINE_ONLY_FLOOR_PAGES.has(path) ? { machines: true } : {}) });

export const RING_PAGES = [
  { id: "tracker", href: "/tracker", label: "Plan Tracker" },
  { id: "handover", href: "/handover", label: "Daily log" },
  { id: "closeout", href: "/closeout", label: "Close-out log" },
  { id: "dashboard", href: "/", label: "Dashboard" },
  { id: "dash-material", href: "/dashboards/material", label: "Material dashboard" },
  { id: "dash-consumables", href: "/dashboards/consumables", label: "Consumables dashboard" },
  { id: "dash-closeout", href: "/dashboards/closeout", label: "Close-out dashboard" },
  { id: "material", href: "/material", label: "Material" },
  { id: "physical", href: "/physical", label: "Physical Material" },
  { id: "consumables", href: "/consumables", label: "Consumables" },
  { id: "shifts", href: "/shifts", label: "Daily attendance" },
  { id: "downtime", href: "/shifts?view=downtime", label: "Machine stops" },
  { id: "floor3d", href: "/floor", label: "3D Floor" },
  floor("cut", "/worklist/cut", "TR", "Fabrication worklist"),
  floor("welding", "/worklist/welding", "TR", "Welding worklist"),
  floor("shotblast", "/worklist/shotblast", "TR", "Shot Blast worklist"),
  floor("painting", "/worklist/painting", "TR", "Painting worklist"),
  floor("lv-punching", "/worklist/punching", "LV", "LV Punching"),
  floor("lv-bending", "/worklist/bending", "LV", "LV Bending"),
  floor("lv-painting", "/worklist/painting", "LV", "LV Painting"),
  { id: "chat", href: "/chat", label: "Chat" },
  { id: "inbox", href: "/inbox", label: "Inbox" },
  { id: "trace", href: "/trace", label: "Trace" },
  { id: "ai", href: "/ai", label: "AI assistant page", need: "ai" },
  { id: "orders", href: "/orders", label: "Orders Registry", need: "admin" },
  { id: "import", href: "/import", label: "Weekly plan import", need: "admin" },
  { id: "calendar", href: "/calendar", label: "Factory Calendar", need: "admin" },
  { id: "settings", href: "/admin/settings", label: "Settings", need: "admin" },
  { id: "history", href: "/admin/history", label: "Change history", need: "admin" },
  { id: "workers", href: "/admin/workers", label: "Production Workers", need: "admin", perm: "workers.manage" },
  { id: "machines", href: "/admin/machines", label: "Machines & Lines", need: "admin", perm: "machines.manage", machines: true },
  { id: "standard-times", href: "/admin/standard-times", label: "Standard Times & Capacity", need: "admin" },
  { id: "users", href: "/admin/users", label: "Users & Permissions", need: "owner" },
  { id: "ai-settings", href: "/admin/ai", label: "AI assistant settings", need: "owner" },
] as const satisfies readonly RingPage[];

export type RingPageId = (typeof RING_PAGES)[number]["id"];
/** A page on the ring: "page:" and its id. */
export type PageRingItem = `page:${RingPageId}`;

export const pageRingItem = (id: RingPageId): PageRingItem => `page:${id}`;
/** Every page the ring may hold, in the menus' order. */
export const AI_RING_PAGES: readonly PageRingItem[] = RING_PAGES.map((p) => pageRingItem(p.id));

const BY_ITEM: ReadonlyMap<string, RingPage> = new Map(RING_PAGES.map((p) => [`page:${p.id}`, p]));
/** The page a ring item opens, or null for a tile that is not a page. */
export const ringPageOf = (item: string): RingPage | null => BY_ITEM.get(item) ?? null;

/** Who is asking, as the menus read them. */
export interface RingPageAccess {
  /** The screens switched off for them (hiddenTabsOf). */
  hidden: ReadonlySet<string>;
  /** Their own line — where a screen whose address names none opens. */
  line: ProductLine;
  machinePlanning: boolean;
  isAdmin: boolean;
  isOwner: boolean;
  perms: ReadonlySet<string>;
  /** The assistant is open to them. */
  ai: boolean;
}

/** The pages open to this person on the ring — the ones their menus list. */
export function ringPagesFor(a: RingPageAccess): PageRingItem[] {
  return (RING_PAGES as readonly RingPage[])
    .filter((p) => {
      if (p.machines && !a.machinePlanning) return false;
      if (p.need === "owner" && !a.isOwner) return false;
      if (p.need === "ai" && !a.ai) return false;
      // a tool with its own key follows the key, admins included; one without is an admin's
      if (p.need === "admin" && !(p.perm ? a.perms.has(p.perm) : a.isAdmin)) return false;
      // a route with a screen per line (the Plan Tracker): with the person's
      // own line's off it opens on the other's (firstVisiblePath)
      return canSeePath(a.hidden, p.href, a.line) || seesOnAnyLine(a.hidden, p.href);
    })
    .map((p) => pageRingItem(p.id as RingPageId));
}
