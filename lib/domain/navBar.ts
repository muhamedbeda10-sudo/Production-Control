// The phone's bottom bar (components/AppNav): the plant's questions a thumb
// reaches in one tap — Dashboard, Planning, Tracking, Shifts — then More (the
// drawer, every other place). Pure: what a tap on a tab does.

/** A place of a menu group; `main` marks the one its tab opens. */
export interface TabLink {
  href: string;
  main?: boolean;
}

/** What a tap on a bottom tab does. */
export type TabTap = { go: string } | { sheet: true };

/** The place a group opens on: its main one, else its first. */
export const mainHref = (links: readonly TabLink[]): string => (links.find((l) => l.main) ?? links[0]).href;

/** Outside its group, a tap opens the group's main place (else its first);
 *  on its lit tab, the group's places open in a sheet — when there is more
 *  than one to pick from. A group with no place has no tab. */
export function tabTap(links: readonly TabLink[], active: boolean): TabTap | null {
  if (links.length === 0) return null;
  if (active && links.length > 1) return { sheet: true };
  return { go: mainHref(links) };
}
