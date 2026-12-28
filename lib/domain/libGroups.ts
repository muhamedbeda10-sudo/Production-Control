// Which group of Setup each library table is of: the menu of every page reads it, so it stands apart from the tables'
// own columns (docs/performance.md 3). Pure.

export type LibGroup = "bom" | "settings" | "forms";
export const LIB_GROUP = {
  gaps: "bom",
  depts: "settings", deptPapers: "settings", machines: "settings", targets: "settings", components: "settings", mtrItems: "settings", bomRoutes: "settings", routing: "settings", cutPrograms: "settings",
  forms: "forms", formCodes: "forms",
} as const satisfies Record<string, LibGroup>;
export type LibTableId = keyof typeof LIB_GROUP;
/** Factory settings opens on its first table. */
export const FIRST_SETTING: LibTableId = "depts";
/** The group of a table an address names; null = no table of the library. */
export const groupOfTable = (id: string): LibGroup | null => (Object.hasOwn(LIB_GROUP, id) ? LIB_GROUP[id as LibTableId] : null);
