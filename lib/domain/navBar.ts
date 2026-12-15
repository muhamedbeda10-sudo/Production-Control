// The menu's groups (components/AppNav): the place a group opens on. Pure.

/** A place of a menu group; `main` marks the one its tab opens. */
export interface TabLink {
  href: string;
  main?: boolean;
}

/** The place a group opens on: its main one, else its first. */
export const mainHref = (links: readonly TabLink[]): string => (links.find((l) => l.main) ?? links[0]).href;
